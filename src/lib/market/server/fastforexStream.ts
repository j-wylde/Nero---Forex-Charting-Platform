import 'server-only';
import WebSocket from 'ws';
import { isMetal, parseStreamMessage } from '../fastforex/protocol';
import type { StreamEvent } from '../providers/types';
import { MarketError } from '../types';
import { fastforexKey, fastforexSymbolLimit, fastforexWsUrl } from './fastforexClient';

/**
 * One shared connection to FastForex for the whole server: a standard plan allows
 * two connections of five symbols, and the key must stay on the server.
 */

interface Watcher {
  symbol: string;
  push(event: StreamEvent): void;
  fail(error: MarketError): void;
  end(): void;
}

const OPEN_TIMEOUT_MS = 12_000;
const watchers = new Set<Watcher>();
let socket: WebSocket | null = null;
let opening: Promise<void> | null = null;
let onAuth: ((error?: MarketError) => void) | null = null;

const send = (frame: Record<string, unknown>) => {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(frame));
};

/** The `1s` streams send at most one price a second per symbol: plenty for a chart. */
const subscribeFrame = (symbol: string, op: 'subscribe' | 'unsubscribe') =>
  ({ op, stream: isMetal(symbol) ? 'metals1s' : 'fx1s', pairs: [symbol] });

function shutDown() {
  const old = socket;
  socket = null;
  old?.removeAllListeners();
  old?.on('error', () => undefined);
  old?.close();
  const ended = [...watchers];
  watchers.clear();
  for (const watcher of ended) watcher.end();
}

function receive(raw: string) {
  const message = parseStreamMessage(raw);
  if (!message) return;
  if (message.kind === 'authed') onAuth?.();
  else if (message.kind === 'tick') {
    for (const watcher of watchers) if (watcher.symbol === message.symbol) watcher.push({ tick: message.tick });
  } else if (message.kind === 'error') {
    const code = message.status === 429 ? 'rate_limited' : message.status === 401 || message.status === 403 ? 'forbidden' : 'upstream';
    const text = code === 'forbidden' ? `FastForex stream: ${message.message}. Your plan may not include it.` : `FastForex stream: ${message.message}`;
    const error = new MarketError(code, text, code === 'rate_limited' ? 60 : undefined);
    if (onAuth) onAuth(error);
    else for (const watcher of [...watchers]) watcher.fail(error);
  }
}

async function connect(): Promise<void> {
  if (socket?.readyState === WebSocket.OPEN) return;
  opening ??= new Promise<void>((resolve, reject) => {
    const next = new WebSocket(fastforexWsUrl(), { handshakeTimeout: OPEN_TIMEOUT_MS });
    const timer = setTimeout(() => finish(new MarketError('upstream', 'FastForex price stream did not answer')), OPEN_TIMEOUT_MS);
    let done = false;
    const finish = (error?: MarketError) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      onAuth = null;
      if (error) {
        next.removeAllListeners();
        next.on('error', () => undefined);
        next.close();
        reject(error);
      } else {
        socket = next;
        next.on('close', () => {
          if (socket === next) shutDown();
        });
        resolve();
      }
    };
    next.on('error', () => undefined);
    next.once('close', () => finish(new MarketError('upstream', 'FastForex price stream was unreachable')));
    onAuth = finish;
    next.on('message', (data) => receive(String(data)));
    next.once('open', () => next.send(JSON.stringify({ op: 'auth', key: fastforexKey() })));
  }).finally(() => {
    opening = null;
  });
  return opening;
}

/** Live bid and ask of one market. */
export async function* fastforexStream(symbol: string, signal: AbortSignal): AsyncGenerator<StreamEvent> {
  await connect();
  const streamed = new Set([...watchers].map((w) => w.symbol));
  if (!streamed.has(symbol) && streamed.size >= fastforexSymbolLimit()) {
    throw new MarketError('rate_limited', `FastForex streams at most ${fastforexSymbolLimit()} markets at once on this plan`, 60);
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
  if (!streamed.has(symbol)) send(subscribeFrame(symbol, 'subscribe'));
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
      if (!rest.some((w) => w.symbol === symbol)) send(subscribeFrame(symbol, 'unsubscribe'));
      if (!rest.length) shutDown();
    }
  }
}

/** Closes the connection. Used by tests. */
export function resetFastforexStream() {
  shutDown();
  opening = null;
  onAuth = null;
}
