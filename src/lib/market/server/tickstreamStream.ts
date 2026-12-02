import 'server-only';
import WebSocket from 'ws';
import type { StreamEvent } from '../providers/types';
import { parseStreamMessage } from '../tickstream/protocol';
import { MarketError } from '../types';
import { tickstreamKey, tickstreamStreamUrl, tickstreamSymbolLimit } from './tickstreamClient';

/**
 * One shared stream to tick-stream for the whole server: an account may hold
 * only one connection on the free plan, and the key must stay on the server.
 */

interface Watcher {
  symbol: string;
  push(event: StreamEvent): void;
  fail(error: MarketError): void;
  end(): void;
}

const OPEN_TIMEOUT_MS = 12_000;
/** The server closes a connection it has heard nothing from for 45 seconds. */
const PING_MS = 20_000;

const watchers = new Set<Watcher>();
let socket: WebSocket | null = null;
let opening: Promise<void> | null = null;
let pinger: ReturnType<typeof setInterval> | null = null;

const send = (frame: Record<string, unknown>) => {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(frame));
};

function shutDown() {
  if (pinger) clearInterval(pinger);
  pinger = null;
  const old = socket;
  socket = null;
  old?.removeAllListeners();
  old?.on('error', () => undefined);
  old?.close();
  const ended = [...watchers];
  watchers.clear();
  for (const watcher of ended) watcher.end();
}

const FATAL: Record<string, string> = {
  plan_required: 'Your Tick-stream plan does not include this market',
  unknown_symbol: 'Tick-stream does not stream this market',
  symbol_limit_reached: 'Tick-stream’s symbol limit for your plan is reached',
  too_many_connections: 'Tick-stream allows no more connections on your plan',
};

function receive(raw: string) {
  const message = parseStreamMessage(raw);
  if (!message) return;
  if (message.kind === 'ping') {
    send({ op: 'pong' });
    for (const watcher of watchers) watcher.push('heartbeat');
  } else if (message.kind === 'tick') {
    for (const watcher of watchers) if (watcher.symbol === message.symbol) watcher.push({ tick: message.tick });
  } else if (message.kind === 'error') {
    const text = FATAL[message.code] ?? message.message;
    const code = message.code === 'symbol_limit_reached' || message.code === 'too_many_connections' ? 'rate_limited' : 'upstream';
    // The error does not name its symbol, so every reader is told rather than left waiting.
    for (const watcher of [...watchers]) watcher.fail(new MarketError(code, text, 60));
  }
}

async function connect(): Promise<void> {
  if (socket?.readyState === WebSocket.OPEN) return;
  opening ??= new Promise<void>((resolve, reject) => {
    const next = new WebSocket(`${tickstreamStreamUrl()}?${new URLSearchParams({ key: tickstreamKey() })}`, { handshakeTimeout: OPEN_TIMEOUT_MS });
    next.on('error', () => undefined);
    next.once('close', () => reject(new MarketError('upstream', 'Tick-stream price stream was unreachable')));
    next.once('open', () => {
      next.removeAllListeners('close');
      socket = next;
      next.on('message', (data) => receive(String(data)));
      next.on('close', () => {
        if (socket === next) shutDown();
      });
      pinger = setInterval(() => send({ op: 'ping' }), PING_MS);
      pinger.unref?.();
      resolve();
    });
  }).finally(() => {
    opening = null;
  });
  return opening;
}

/** Live trades of one market. */
export async function* tickstreamStream(symbol: string, signal: AbortSignal): AsyncGenerator<StreamEvent> {
  await connect();
  const streamed = new Set([...watchers].map((w) => w.symbol));
  if (!streamed.has(symbol) && streamed.size >= tickstreamSymbolLimit()) {
    throw new MarketError('rate_limited', `Tick-stream streams at most ${tickstreamSymbolLimit()} markets at once on this plan`, 60);
  }

  const queue: StreamEvent[] = [];
  let wake: (() => void) | null = null;
  let ended = false;
  let failure: MarketError | null = null;
  const notify = () => {
    wake?.();
    wake = null;
  };
  const watcher: Watcher = {
    symbol,
    push(event) {
      if (queue.length > 500) queue.splice(0, 250);
      queue.push(event);
      notify();
    },
    fail(error) {
      failure = error;
      ended = true;
      notify();
    },
    end() {
      ended = true;
      notify();
    },
  };
  const abort = () => watcher.end();
  signal.addEventListener('abort', abort, { once: true });

  watchers.add(watcher);
  if (!streamed.has(symbol)) send({ op: 'subscribe', channel: 'ticks', symbols: [symbol] });

  try {
    yield 'heartbeat';
    while (!ended && !signal.aborted) {
      const event = queue.shift();
      if (event) yield event;
      else await new Promise<void>((resolve) => (wake = resolve));
    }
    if (failure) throw failure;
  } finally {
    signal.removeEventListener('abort', abort);
    if (watchers.delete(watcher)) {
      const rest = [...watchers];
      if (!rest.some((w) => w.symbol === symbol)) send({ op: 'unsubscribe', channel: 'ticks', symbols: [symbol] });
      if (!rest.length) shutDown();
    }
  }
}

/** Closes the connection. Used by tests. */
export function resetTickstreamStream() {
  shutDown();
  opening = null;
}
