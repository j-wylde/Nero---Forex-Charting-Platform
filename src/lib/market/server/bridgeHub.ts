import 'server-only';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  BRIDGE_MAX_BARS, bridgeCategory, decodeKey, formatReply, parseResult, parseSync, resolveClock, symbolKey, toAppBar,
  type BridgeSymbolInfo, type BridgeTask, type ServerClock,
} from '../bridge/protocol';
import type { StreamEvent } from '../providers/types';
import type { MarketSymbol } from '../symbols';
import { MarketError, type Candle } from '../types';

/**
 * What the app knows about each connected MetaTrader terminal. It lives in memory
 * only: nothing from a broker's feed is written to disk, and a terminal that
 * closes simply stops supplying data. The terminal does all the work of
 * reading its broker; the app only asks.
 */

/** A terminal that has not synced for this long is treated as closed. */
export const ONLINE_MS = 15_000;
const TASK_TIMEOUT_MS = 20_000;
/** A market stays watched this long after the last chart asked for it. */
const WATCH_TTL_MS = 90_000;
const MAX_BRIDGES = 5;
const MAX_SYMBOLS = 3000;
const MAX_TASKS = 40;
/** How long the terminal waits between syncs, normally and while work is queued. */
const SYNC_MS = 400;

const env = (name: string) => process.env[name]?.trim() || '';

/** The shared secret. Long enough that guessing it is not a realistic attack. */
export const bridgeConfigured = () => env('MT_BRIDGE_TOKEN').length >= 16 && env('DISABLE_MT') !== 'true';

const digest = (value: string) => createHash('sha256').update(value).digest();

/** Compares in constant time, so the check does not reveal how much of a guess was right. */
export function tokenMatches(given: string | null): boolean {
  if (!bridgeConfigured()) return false;
  return timingSafeEqual(digest(given ?? ''), digest(env('MT_BRIDGE_TOKEN')));
}

interface Task extends BridgeTask {
  sent: boolean;
  resolve(result: { bars: Candle[]; hasMore: boolean }): void;
  reject(error: Error): void;
  timer: ReturnType<typeof setTimeout>;
}

interface Listener {
  symbol: string;
  tf: string;
  push(event: StreamEvent): void;
}

interface Quote {
  /** True UTC. */
  time: number;
  bid: number;
  ask: number;
}

interface Bridge {
  name: string;
  platform: 'MT4' | 'MT5';
  company: string;
  server: string;
  requestedZone: string;
  clock: ServerClock;
  lastSeen: number;
  symbols: Map<string, BridgeSymbolInfo>;
  quotes: Map<string, Quote>;
  tasks: Map<string, Task>;
  watches: Map<string, { symbol: string; tf: string; until: number }>;
  listeners: Set<Listener>;
  /** The last bar sent to each stream, so an unchanged bar is not sent again. */
  lastBars: Map<string, string>;
}

interface Hub {
  bridges: Map<string, Bridge>;
}

const holder = globalThis as unknown as { __chartingPipsBridgeHub?: Hub };
const hub = (): Hub => (holder.__chartingPipsBridgeHub ??= { bridges: new Map() });

export const bridgeOnline = (bridge: Bridge, now = Date.now()) => now - bridge.lastSeen < ONLINE_MS;

const offlineError = (name: string) =>
  new MarketError('upstream', `Your MetaTrader terminal “${name}” is not connected. Open it, and check the NeroBridge Expert Advisor is running on a chart.`);

// ---------------------------------------------------------------------------
// Sync from the terminal

/** Handles one sync request and returns the reply text. */
export function ingestSync(text: string): string {
  const message = parseSync(text);
  const hello = message.hello;
  if (!hello) throw new MarketError('bad_request', 'The sync has no header line');
  const { bridges } = hub();
  let bridge = bridges.get(hello.name);
  if (!bridge) {
    if (bridges.size >= MAX_BRIDGES) throw new MarketError('forbidden', `At most ${MAX_BRIDGES} terminals can connect`);
    bridge = {
      name: hello.name, platform: hello.platform, company: '', server: '', requestedZone: '', clock: resolveClock('auto', null),
      lastSeen: 0, symbols: new Map(), quotes: new Map(), tasks: new Map(), watches: new Map(), listeners: new Set(), lastBars: new Map(),
    };
    bridges.set(hello.name, bridge);
  }
  const now = Date.now();
  bridge.lastSeen = now;
  bridge.platform = hello.platform;
  bridge.company = hello.company;
  bridge.server = hello.server;
  // The clock is read again only when what the terminal reports changes.
  const clockKey = `${hello.timezone}|${hello.offset ?? '?'}`;
  if (clockKey !== bridge.requestedZone) {
    bridge.requestedZone = clockKey;
    bridge.clock = resolveClock(hello.timezone, hello.offset);
  }

  if (message.symbols) {
    bridge.symbols = new Map(message.symbols.slice(0, MAX_SYMBOLS).map((s) => [s.symbol, s]));
  }
  for (const quote of message.quotes) {
    if (!bridge.symbols.has(quote.symbol)) continue;
    // A quote's time is the broker's clock; a stale or odd one is replaced by the moment it arrived.
    const utc = bridge.clock.toUtc(quote.time);
    const time = Math.abs(utc - now / 1000) < 3 * 86_400 ? utc : Math.floor(now / 1000);
    bridge.quotes.set(quote.symbol, { time, bid: quote.bid, ask: quote.ask });
    for (const listener of bridge.listeners) {
      if (listener.symbol === quote.symbol && listener.tf === 'tick') {
        listener.push({ tick: { time, price: quote.bid, bid: quote.bid, ask: quote.ask } });
      }
    }
  }
  for (const raw of message.bars) {
    if (!bridge.symbols.has(raw.symbol)) continue;
    const bar = toAppBar(raw, raw.tf, bridge.clock);
    const key = `${raw.symbol}|${raw.tf}`;
    const signature = `${bar.time}|${bar.open}|${bar.high}|${bar.low}|${bar.close}|${bar.volume}`;
    if (bridge.lastBars.get(key) === signature) continue;
    bridge.lastBars.set(key, signature);
    for (const listener of bridge.listeners) {
      if (listener.symbol === raw.symbol && listener.tf === raw.tf) listener.push({ bar });
    }
  }

  const tasks: BridgeTask[] = [];
  for (const task of bridge.tasks.values()) {
    if (task.sent) continue;
    task.sent = true;
    tasks.push({ id: task.id, symbol: task.symbol, tf: task.tf, before: task.before, count: task.count });
  }
  const watches = [];
  for (const [key, watch] of bridge.watches) {
    if (watch.until < now && ![...bridge.listeners].some((l) => l.symbol === watch.symbol && l.tf === watch.tf)) bridge.watches.delete(key);
    else watches.push({ symbol: watch.symbol, tf: watch.tf });
  }
  // Streams hold their markets open for as long as they listen.
  for (const listener of bridge.listeners) {
    if (listener.tf !== 'tick' && !watches.some((w) => w.symbol === listener.symbol && w.tf === listener.tf)) {
      watches.push({ symbol: listener.symbol, tf: listener.tf });
    }
  }
  return formatReply({ tasks, watches, nextMs: SYNC_MS });
}

/** Handles the terminal's answer to a history task. */
export function ingestResult(bridgeName: string, id: string, text: string): void {
  const bridge = hub().bridges.get(bridgeName);
  const task = bridge?.tasks.get(id);
  // A result nobody asked for (or that already timed out) is dropped.
  if (!bridge || !task) return;
  bridge.lastSeen = Date.now();
  bridge.tasks.delete(id);
  clearTimeout(task.timer);
  const result = parseResult(text);
  if (!result.ok) {
    task.reject(new MarketError('upstream', `Your terminal could not read ${task.symbol}${result.message ? `: ${result.message}` : ''}`));
    return;
  }
  const bars = result.bars.map((raw) => toAppBar(raw, task.tf, bridge.clock));
  task.resolve({ bars, hasMore: result.more });
}

// ---------------------------------------------------------------------------
// Asking the terminal

function bridgeFor(code: string): { bridge: Bridge; symbol: string } {
  const decoded = decodeKey(code);
  if (!decoded) throw new MarketError('bad_request', 'Not a MetaTrader market');
  const bridge = hub().bridges.get(decoded.bridge);
  if (!bridge || !bridgeOnline(bridge)) throw offlineError(decoded.bridge);
  if (!bridge.symbols.has(decoded.symbol)) {
    throw new MarketError('unsupported', `${decoded.symbol} is not in the Market Watch of your “${bridge.name}” terminal. Add it there and it appears here.`);
  }
  return { bridge, symbol: decoded.symbol };
}

const watchKey = (symbol: string, tf: string) => `${symbol}|${tf}`;

/** Asks the terminal for bars. `before` is a true-UTC time (a trading day for D1) the bars must open before. */
export function requestBars(code: string, tf: string, before: number | undefined, count: number): Promise<{ bars: Candle[]; hasMore: boolean }> {
  const { bridge, symbol } = bridgeFor(code);
  if (bridge.tasks.size >= MAX_TASKS) throw new MarketError('rate_limited', 'The terminal has too many requests waiting', 5);
  // Intraday cut-offs are read by the broker's clock; daily bars carry the server's date already.
  const wall = before === undefined ? 0 : tf === 'D1' ? before : bridge.clock.toWall(before);
  const wanted = Math.max(1, Math.min(Math.floor(count), BRIDGE_MAX_BARS));
  bridge.watches.set(watchKey(symbol, tf), { symbol, tf, until: Date.now() + WATCH_TTL_MS });
  return new Promise((resolve, reject) => {
    const id = randomBytes(6).toString('hex');
    const timer = setTimeout(() => {
      bridge.tasks.delete(id);
      reject(offlineError(bridge.name));
    }, TASK_TIMEOUT_MS);
    timer.unref?.();
    bridge.tasks.set(id, {
      id, symbol, tf, before: wall, count: wanted, sent: false, timer, reject,
      resolve: ({ bars, hasMore }) => resolve({ bars: before === undefined ? bars : bars.filter((c) => c.time < before), hasMore }),
    });
  });
}

/** The newest quote, with the broker's previous daily close for the change. */
export function bridgeQuote(code: string): { bid: number; ask: number; time: number; prevClose: number | null } | 'offline' | undefined {
  const decoded = decodeKey(code);
  const bridge = decoded && hub().bridges.get(decoded.bridge);
  if (!decoded || !bridge) return undefined;
  if (!bridgeOnline(bridge)) return 'offline';
  const quote = bridge.quotes.get(decoded.symbol);
  const info = bridge.symbols.get(decoded.symbol);
  return quote && info ? { ...quote, prevClose: info.prevClose } : undefined;
}

/** Seconds the broker's server day runs ahead of UTC right now, to place a live price in its daily bar. */
export function bridgeSessionShift(code: string): number | undefined {
  const decoded = decodeKey(code);
  const bridge = decoded && hub().bridges.get(decoded.bridge);
  return bridge ? bridge.clock.offsetAt(Date.now() / 1000) : undefined;
}

/** Live bars and prices for one market, for as long as the reader listens and the terminal stays connected. */
export async function* bridgeStream(code: string, tf: string, signal: AbortSignal): AsyncGenerator<StreamEvent> {
  const { bridge, symbol } = bridgeFor(code);
  const queue: StreamEvent[] = [];
  let wake: (() => void) | null = null;
  const notify = () => {
    wake?.();
    wake = null;
  };
  const push = (event: StreamEvent) => {
    // A reader that has fallen far behind only needs the newest updates.
    if (queue.length > 500) queue.splice(0, 250);
    queue.push(event);
    notify();
  };
  const bars: Listener = { symbol, tf, push };
  const ticks: Listener = { symbol, tf: 'tick', push };
  bridge.listeners.add(bars);
  bridge.listeners.add(ticks);
  // A fresh listener should see the bar as it stands, even if it has not changed since.
  bridge.lastBars.delete(watchKey(symbol, tf));
  const abort = notify;
  signal.addEventListener('abort', abort, { once: true });
  const beat = setInterval(() => queue.length === 0 && push('heartbeat'), 5000);
  beat.unref?.();
  try {
    yield 'heartbeat';
    while (!signal.aborted) {
      // A closed terminal ends the stream; the browser reconnects and shows that it is waiting.
      if (!bridgeOnline(bridge)) return;
      const event = queue.shift();
      if (event) yield event;
      else await new Promise<void>((resolve) => { wake = resolve; setTimeout(resolve, 2000).unref?.(); });
    }
  } finally {
    clearInterval(beat);
    signal.removeEventListener('abort', abort);
    bridge.listeners.delete(bars);
    bridge.listeners.delete(ticks);
  }
}

// ---------------------------------------------------------------------------
// What the terminals offer

const slug = (text: string) => text.replace(/\s+/g, ' ').trim();

/** The markets of every terminal that has connected, as catalogue entries. */
export function bridgeMarkets(): MarketSymbol[] {
  const markets: MarketSymbol[] = [];
  for (const bridge of hub().bridges.values()) {
    const origin = [slug(bridge.company) || bridge.name, bridge.server && slug(bridge.server)].filter(Boolean).join(' · ');
    const note = `${origin} (${bridge.platform}). Prices come from your own terminal; daily and longer bars follow the broker’s server day (${bridge.clock.name}).`;
    for (const info of bridge.symbols.values()) {
      const key = symbolKey(bridge.name, info.symbol);
      if (!key) continue;
      markets.push({
        id: `MT:${key}`,
        ticker: info.symbol,
        source: 'mt',
        code: key,
        name: info.description || info.symbol,
        category: bridgeCategory(info.path, info.symbol, info.description),
        precision: info.digits,
        note,
      });
    }
  }
  return markets;
}

export interface BridgeStatus {
  name: string;
  platform: 'MT4' | 'MT5';
  company: string;
  server: string;
  online: boolean;
  symbols: number;
  clock: string;
  /** True when the server clock could not be measured and UTC was assumed. */
  clockGuessed: boolean;
  lastSeen: number;
}

export function bridgeStatuses(): BridgeStatus[] {
  return [...hub().bridges.values()].map((b) => ({
    name: b.name, platform: b.platform, company: b.company, server: b.server, online: bridgeOnline(b),
    symbols: b.symbols.size, clock: b.clock.name, clockGuessed: b.clock.guessed, lastSeen: b.lastSeen,
  }));
}

/** Forgets every terminal. Used by tests. */
export function resetBridgeHub() {
  for (const bridge of hub().bridges.values()) for (const task of bridge.tasks.values()) clearTimeout(task.timer);
  hub().bridges.clear();
}
