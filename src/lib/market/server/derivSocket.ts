import 'server-only';
import WebSocket from 'ws';
import { parseDerivMessage, type DerivMessage } from '../deriv/protocol';
import { MarketError } from '../types';

export interface DerivSubscription {
  /** The first reply, which carries the current data. */
  first: DerivMessage;
  /** False once the connection has gone or the subscription was closed. */
  active(): boolean;
  close(): void;
}

export interface DerivSocketOptions {
  timeoutMs?: number;
  pingMs?: number;
  /** Close the connection after this long with nothing to do. */
  idleMs?: number;
}

interface Pending {
  resolve(message: DerivMessage): void;
  reject(error: MarketError): void;
  timer: ReturnType<typeof setTimeout>;
}

export function derivError(error: NonNullable<DerivMessage['error']>): MarketError {
  const text = `Deriv: ${error.message ?? error.code ?? 'request failed'}`;
  switch (error.code) {
    case 'RateLimit':
      return new MarketError('rate_limited', text, 60);
    case 'InvalidSymbol':
    case 'UnknownSymbol':
    case 'InvalidSymbolCode':
      return new MarketError('unsupported', text);
    case 'InputValidationFailed':
      return new MarketError('bad_request', text);
    case 'MarketIsClosed':
      return new MarketError('no_data', text);
    default:
      return new MarketError('upstream', text);
  }
}

/**
 * One shared connection to Deriv for the whole server process. Requests are
 * matched to replies by `req_id`; subscription updates reuse that id.
 */
export class DerivSocket {
  private socket: WebSocket | null = null;
  private opening: Promise<WebSocket> | null = null;
  private pending = new Map<number, Pending>();
  private listeners = new Map<number, (message: DerivMessage) => void>();
  private nextId = 1;
  private ping: ReturnType<typeof setInterval> | null = null;
  private lastUsed = Date.now();
  private options: Required<DerivSocketOptions>;

  constructor(
    private url: () => string,
    options: DerivSocketOptions = {},
  ) {
    this.options = { timeoutMs: 12_000, pingMs: 20_000, idleMs: 120_000, ...options };
  }

  async request(payload: Record<string, unknown>): Promise<DerivMessage> {
    return (await this.send(payload)).message;
  }

  async subscribe(
    payload: Record<string, unknown>,
    onUpdate: (message: DerivMessage) => void,
  ): Promise<DerivSubscription> {
    let subscriptionId: string | undefined;
    const { message, id, socket } = await this.send({ ...payload, subscribe: 1 }, onUpdate);
    subscriptionId = message.subscription?.id;
    return {
      first: message,
      active: () => this.socket === socket && this.listeners.has(id),
      close: () => {
        if (!this.listeners.delete(id)) return;
        if (subscriptionId && this.socket === socket && socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ forget: subscriptionId }));
        }
      },
    };
  }

  close(): void {
    const socket = this.socket;
    if (socket) this.reset(socket, 'Deriv connection closed');
  }

  private async send(
    payload: Record<string, unknown>,
    onUpdate?: (message: DerivMessage) => void,
  ): Promise<{ message: DerivMessage; id: number; socket: WebSocket }> {
    this.lastUsed = Date.now();
    const socket = await this.connect();
    const id = this.nextId++;
    const message = await new Promise<DerivMessage>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        this.listeners.delete(id);
        reject(new MarketError('upstream', 'Deriv timed out'));
      }, this.options.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      // Registered before sending so that no update can slip past.
      if (onUpdate) this.listeners.set(id, onUpdate);
      socket.send(JSON.stringify({ ...payload, req_id: id }), (error) => {
        if (error) this.reset(socket, 'Deriv connection was lost');
      });
    });
    return { message, id, socket };
  }

  private connect(): Promise<WebSocket> {
    if (this.socket?.readyState === WebSocket.OPEN) return Promise.resolve(this.socket);
    if (this.opening) return this.opening;
    this.opening = new Promise<WebSocket>((resolve, reject) => {
      let socket: WebSocket;
      try {
        socket = new WebSocket(this.url(), { handshakeTimeout: this.options.timeoutMs });
      } catch {
        this.opening = null;
        reject(new MarketError('upstream', 'Deriv address is invalid'));
        return;
      }
      let opened = false;
      socket.on('open', () => {
        opened = true;
        this.socket = socket;
        this.opening = null;
        this.startPing(socket);
        resolve(socket);
      });
      socket.on('message', (data) => this.receive(String(data)));
      // 'close' always follows 'error', and does the cleanup.
      socket.on('error', () => undefined);
      socket.on('close', () => {
        if (opened) return this.reset(socket, 'Deriv connection was lost');
        this.opening = null;
        reject(new MarketError('upstream', 'Deriv was unreachable'));
      });
    });
    return this.opening;
  }

  private receive(raw: string) {
    const message = parseDerivMessage(raw);
    const id = message?.req_id;
    if (!message || id === undefined) return;
    const waiting = this.pending.get(id);
    if (waiting) {
      this.pending.delete(id);
      clearTimeout(waiting.timer);
      if (message.error) {
        this.listeners.delete(id);
        waiting.reject(derivError(message.error));
      } else waiting.resolve(message);
      return;
    }
    if (message.error) {
      this.listeners.delete(id);
      return;
    }
    const listener = this.listeners.get(id);
    if (listener) listener(message);
    // Nobody wants this stream any more (e.g. its first reply came too late).
    else if (message.subscription?.id) this.socket?.send(JSON.stringify({ forget: message.subscription.id }));
  }

  private startPing(socket: WebSocket) {
    this.stopPing();
    this.ping = setInterval(() => {
      const idle = Date.now() - this.lastUsed > this.options.idleMs;
      if (idle && !this.pending.size) this.reset(socket, 'Deriv connection closed');
      else if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ ping: 1 }));
    }, this.options.pingMs);
    this.ping.unref?.();
  }

  private stopPing() {
    if (this.ping) clearInterval(this.ping);
    this.ping = null;
  }

  private reset(socket: WebSocket, reason: string) {
    if (this.socket !== socket) return;
    this.socket = null;
    this.stopPing();
    for (const waiting of this.pending.values()) {
      clearTimeout(waiting.timer);
      waiting.reject(new MarketError('upstream', reason));
    }
    this.pending.clear();
    this.listeners.clear();
    socket.close();
  }

  /** Marks the connection as still wanted, e.g. when cached stream data is read. */
  touch() {
    this.lastUsed = Date.now();
  }
}
