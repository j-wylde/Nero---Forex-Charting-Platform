import 'server-only';
import WebSocket from 'ws';
import { CAPITAL_MAX_STREAMED, parseCapitalMessage } from '../capital/protocol';
import type { StreamEvent } from '../providers/types';
import { MarketError } from '../types';
import { capitalTokens, touchCapitalSession, type CapitalTokens } from './capitalClient';

/**
 * One shared price stream to Capital.com for the whole server. Browsers cannot
 * connect themselves: every message carries the account's session tokens.
 */

interface Watcher {
  epic: string;
  resolution: string;
  push(event: StreamEvent): void;
  end(): void;
}

const PING_MS = 20_000;
const OPEN_TIMEOUT_MS = 12_000;

const watchers = new Set<Watcher>();
let socket: WebSocket | null = null;
let tokens: CapitalTokens | null = null;
let opening: Promise<void> | null = null;
let pinger: ReturnType<typeof setInterval> | null = null;
let nextId = 1;

function send(destination: string, payload?: Record<string, unknown>) {
  if (socket?.readyState !== WebSocket.OPEN || !tokens) return;
  socket.send(JSON.stringify({
    destination,
    correlationId: String(nextId++),
    cst: tokens.cst,
    securityToken: tokens.securityToken,
    ...(payload ? { payload } : {}),
  }));
}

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

function receive(raw: string) {
  const event = parseCapitalMessage(raw);
  if (!event) return;
  for (const watcher of watchers) {
    if (event.kind === 'ack') {
      // A successful ping shows the connection and session are still good.
      if (event.destination === 'ping' && event.ok) watcher.push('heartbeat');
    } else if (event.epic === watcher.epic) {
      if (event.kind === 'quote') watcher.push({ tick: event.tick });
      else if (event.resolution === watcher.resolution) watcher.push({ bar: event.bar });
    }
  }
  if (event.kind === 'ack' && event.destination === 'ping') {
    if (event.ok && tokens) touchCapitalSession(tokens.cst);
    // An expired session cannot be repaired in place: reconnect from scratch.
    else if (!event.ok) shutDown();
  }
}

async function connect(): Promise<void> {
  if (socket?.readyState === WebSocket.OPEN) return;
  opening ??= (async () => {
    const current = await capitalTokens();
    await new Promise<void>((resolve, reject) => {
      const next = new WebSocket(current.streamUrl, { handshakeTimeout: OPEN_TIMEOUT_MS });
      next.on('error', () => undefined);
      next.once('close', () => reject(new MarketError('upstream', 'Capital.com price stream was unreachable')));
      next.once('open', () => {
        next.removeAllListeners('close');
        socket = next;
        tokens = current;
        next.on('message', (data) => receive(String(data)));
        next.on('close', () => {
          if (socket === next) shutDown();
        });
        pinger = setInterval(() => {
          // Signing in again replaces the tokens; keep using the newest.
          void capitalTokens()
            .then((fresh) => {
              tokens = fresh;
              send('ping');
            })
            .catch(() => shutDown());
        }, PING_MS);
        pinger.unref?.();
        resolve();
      });
    });
  })().finally(() => {
    opening = null;
  });
  return opening;
}

/** Live bars and quotes for one market at one resolution. */
export async function* capitalStream(epic: string, resolution: string, signal: AbortSignal): AsyncGenerator<StreamEvent> {
  await connect();
  const streamed = new Set([...watchers].map((w) => w.epic));
  if (!streamed.has(epic) && streamed.size >= CAPITAL_MAX_STREAMED) {
    throw new MarketError('rate_limited', `Capital.com streams at most ${CAPITAL_MAX_STREAMED} markets at once`, 60);
  }

  const queue: StreamEvent[] = [];
  let wake: (() => void) | null = null;
  let ended = false;
  const notify = () => {
    wake?.();
    wake = null;
  };
  const watcher: Watcher = {
    epic,
    resolution,
    push(event) {
      // A reader that has fallen far behind only needs the newest updates.
      if (queue.length > 500) queue.splice(0, 250);
      queue.push(event);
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
  send('marketData.subscribe', { epics: [epic] });
  send('OHLCMarketData.subscribe', { epics: [epic], resolutions: [resolution], type: 'classic' });

  try {
    // The first value tells the caller the stream is connected.
    yield 'heartbeat';
    while (!ended && !signal.aborted) {
      const event = queue.shift();
      if (event) yield event;
      else await new Promise<void>((resolve) => (wake = resolve));
    }
  } finally {
    signal.removeEventListener('abort', abort);
    if (watchers.delete(watcher)) {
      const rest = [...watchers];
      if (!rest.some((w) => w.epic === epic && w.resolution === resolution)) {
        send('OHLCMarketData.unsubscribe', { epics: [epic], resolutions: [resolution] });
      }
      if (!rest.some((w) => w.epic === epic)) send('marketData.unsubscribe', { epics: [epic] });
      if (!rest.length) shutDown();
    }
  }
}

/** Closes the connection. Used by tests. */
export function resetCapitalStream() {
  shutDown();
  opening = null;
  tokens = null;
}
