import 'server-only';
import { BIQUOTE_BATCH, parseQuotes } from '../biquote/protocol';
import type { StreamEvent } from '../providers/types';
import { MarketError } from '../types';
import { biquoteGet } from './biquoteClient';

/**
 * BiQuote's live feed is a SignalR hub. To avoid a client dependency, one shared
 * loop reads the batch endpoint about once a second for every watched market.
 * The poll is not rate limited in practice (limit: 15,000 a minute).
 */

interface Watcher {
  symbol: string;
  last: string;
  push(event: StreamEvent): void;
  fail(error: MarketError): void;
}

const POLL_MS = 1000;
/** Failures in a row before readers are told the feed is down. */
const MAX_FAILURES = 5;

const watchers = new Set<Watcher>();
let timer: ReturnType<typeof setInterval> | null = null;
let busy = false;
let failures = 0;

async function poll() {
  if (busy || !watchers.size) return;
  busy = true;
  try {
    const symbols = [...new Set([...watchers].map((w) => w.symbol))].slice(0, BIQUOTE_BATCH);
    const quotes = new Map(parseQuotes(await biquoteGet('/api/latest', { symbols })).map((q) => [q.symbol, q]));
    failures = 0;
    for (const watcher of watchers) {
      watcher.push('heartbeat');
      const quote = quotes.get(watcher.symbol);
      // A stale quote is the last known price, not a live one: it is not sent as a tick.
      if (!quote || quote.stale) continue;
      const time = quote.time ?? Math.floor(Date.now() / 1000);
      const key = `${time}|${quote.bid}|${quote.ask}`;
      if (key === watcher.last) continue;
      watcher.last = key;
      watcher.push({ tick: { time, price: quote.price, bid: quote.bid, ask: quote.ask } });
    }
  } catch (error) {
    failures += 1;
    if (failures >= MAX_FAILURES) {
      const failure = error instanceof MarketError ? error : new MarketError('upstream', 'BiQuote price feed failed');
      for (const watcher of [...watchers]) watcher.fail(failure);
    }
  } finally {
    busy = false;
  }
}

function stopIfIdle() {
  if (watchers.size || !timer) return;
  clearInterval(timer);
  timer = null;
}

/** Live prices of one market. Ends when the caller aborts. */
export async function* biquoteStream(symbol: string, signal: AbortSignal): AsyncGenerator<StreamEvent> {
  const queue: StreamEvent[] = [];
  let wake: (() => void) | null = null;
  let failure: MarketError | null = null;
  const notify = () => {
    wake?.();
    wake = null;
  };
  const watcher: Watcher = {
    symbol,
    last: '',
    push(event) {
      if (queue.length > 200) queue.splice(0, 100);
      queue.push(event);
      notify();
    },
    fail(error) {
      failure = error;
      notify();
    },
  };
  const abort = () => notify();
  signal.addEventListener('abort', abort, { once: true });
  watchers.add(watcher);
  failures = 0;
  if (!timer) {
    timer = setInterval(() => void poll(), POLL_MS);
    timer.unref?.();
  }
  void poll();
  try {
    yield 'heartbeat';
    while (!signal.aborted) {
      if (failure) throw failure;
      const event = queue.shift();
      if (event) yield event;
      else await new Promise<void>((resolve) => (wake = resolve));
    }
  } finally {
    signal.removeEventListener('abort', abort);
    watchers.delete(watcher);
    stopIfIdle();
  }
}

/** Stops the loop. Used by tests. */
export function resetBiquoteStream() {
  watchers.clear();
  stopIfIdle();
  busy = false;
  failures = 0;
}
