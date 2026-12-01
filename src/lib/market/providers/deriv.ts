import 'server-only';
import { normalizeCandles } from '../candles';
import { candleRequest, DERIV_WS_URL, parseDerivCandles, parseDerivOhlc, parseDerivTick } from '../deriv/protocol';
import { DerivSocket, type DerivSubscription } from '../server/derivSocket';
import { RateLimiter } from '../server/http';
import { MarketError, type Candle, type Quote } from '../types';
import type { MarketDataProvider } from './types';

const PAGE = 5000;
const DAY = 86_400;
/** Deriv allows far fewer requests for history older than this. */
const OLD_HISTORY = 60 * DAY;
/** Wide enough to look past any weekend or holiday closure. */
const CLOSURE_REACH = 14 * DAY;
const MAX_QUOTE_STREAMS = 60;
const QUOTE_IDLE_MS = 3 * 60_000;
/** A silent stream is re-read after this long, in case it stopped working. */
const QUOTE_STALE_MS = 5 * 60_000;
const SNAPSHOT_MS = 60_000;
const UNKNOWN_SYMBOL_MS = 60 * 60_000;

export const derivSocket = new DerivSocket(() => process.env.DERIV_WS_URL || DERIV_WS_URL);

// Published limits per address: 220 requests a minute, 30 for old history.
// Burst plus a minute of refill stays inside both.
const createLimits = () => ({ all: new RateLimiter(60, 2.5), old: new RateLimiter(10, 0.34) });
let limits = createLimits();

const unknownSymbols = new Map<string, number>();

async function take(limiter: RateLimiter, maxWaitSeconds = 3) {
  let wait = limiter.take();
  while (wait) {
    if (wait > maxWaitSeconds) throw new MarketError('rate_limited', 'Too many Deriv requests', wait);
    await new Promise((resolve) => setTimeout(resolve, wait * 1000));
    wait = limiter.take();
  }
}

/** Skips symbols Deriv has already said it does not offer, to save requests. */
function checkSymbol(symbol: string) {
  const until = unknownSymbols.get(symbol);
  if (until && until > Date.now()) throw new MarketError('unsupported', `Deriv does not offer ${symbol}`);
}

function remember(symbol: string, error: unknown): never {
  if (error instanceof MarketError && error.code === 'unsupported') {
    unknownSymbols.set(symbol, Date.now() + UNKNOWN_SYMBOL_MS);
  }
  throw error;
}

interface QuoteState {
  /** The two newest daily bars, which give the price and the previous close. */
  days: Candle[];
  bid: number | null;
  ask: number | null;
  updated: number;
  asked: number;
  streams: DerivSubscription[];
}

const quoteStates = new Map<string, QuoteState>();
const quoteLoads = new Map<string, Promise<QuoteState>>();

function drop(symbol: string) {
  quoteStates.get(symbol)?.streams.forEach((stream) => stream.close());
  quoteStates.delete(symbol);
}

function isCurrent(state: QuoteState, now: number): boolean {
  // Without a stream (closed market, or too many) the snapshot expires sooner.
  if (!state.streams.length) return now - state.updated < SNAPSHOT_MS;
  return state.streams[0].active() && now - state.updated < QUOTE_STALE_MS;
}

function pushDay(state: QuoteState, bar: Candle) {
  const last = state.days[state.days.length - 1];
  if (last && bar.time < last.time) return;
  if (last && bar.time === last.time) state.days[state.days.length - 1] = bar;
  else state.days = [...state.days.slice(-1), bar];
  state.updated = Date.now();
}

/**
 * Subscribes once per watched symbol, so polling the watchlist costs no further
 * requests while the stream is healthy.
 */
async function watch(symbol: string): Promise<QuoteState> {
  drop(symbol);
  const state: QuoteState = { days: [], bid: null, ask: null, updated: 0, asked: Date.now(), streams: [] };
  // Ten days covers weekends and holidays and leaves at least two bars.
  const request = candleRequest({ symbol, granularity: DAY, count: 10 });
  const seed = (rows: unknown) => normalizeCandles(parseDerivCandles(rows)).candles.slice(-2);
  const streaming = [...quoteStates.values()].filter((s) => s.streams.length).length < MAX_QUOTE_STREAMS;

  await take(limits.all);
  if (streaming) {
    try {
      const candles = await derivSocket.subscribe(request, (message) => {
        const bar = parseDerivOhlc(message.ohlc);
        if (bar) pushDay(state, bar);
      });
      state.streams.push(candles);
      state.days = seed(candles.first.candles);
    } catch (error) {
      // A closed market cannot be subscribed to; read it once instead.
      if (!(error instanceof MarketError) || error.code !== 'no_data') throw error;
    }
  }
  if (!state.streams.length) {
    state.days = seed((await derivSocket.request(request)).candles);
  } else if (!limits.all.take()) {
    // Best bid and ask are an extra: the price is complete without them.
    try {
      const ticks = await derivSocket.subscribe({ ticks: symbol }, (message) => {
        const tick = parseDerivTick(message.tick);
        if (tick) Object.assign(state, { bid: tick.bid, ask: tick.ask });
      });
      const tick = parseDerivTick(ticks.first.tick);
      if (tick) Object.assign(state, { bid: tick.bid, ask: tick.ask });
      state.streams.push(ticks);
    } catch {
      // Leave bid and ask empty.
    }
  }
  state.updated = Date.now();
  quoteStates.set(symbol, state);
  return state;
}

function quoteState(symbol: string): Promise<QuoteState> {
  const now = Date.now();
  const known = quoteStates.get(symbol);
  if (known && isCurrent(known, now)) {
    known.asked = now;
    derivSocket.touch();
    return Promise.resolve(known);
  }
  let load = quoteLoads.get(symbol);
  if (!load) {
    load = watch(symbol).finally(() => quoteLoads.delete(symbol));
    quoteLoads.set(symbol, load);
  }
  return load;
}

/** Closes the connection and forgets cached state. Used by tests. */
export function resetDeriv() {
  for (const symbol of [...quoteStates.keys()]) drop(symbol);
  quoteLoads.clear();
  unknownSymbols.clear();
  limits = createLimits();
  derivSocket.close();
}

const code = (seconds: number, timeframe: string) => ({ code: String(seconds), timeframe });

export const deriv: MarketDataProvider = {
  id: 'deriv',
  label: 'Deriv',
  requiresKey: false,
  isConfigured: () => process.env.DISABLE_DERIV !== 'true',
  maxBarsPerRequest: PAGE,
  // Daily is the largest Deriv offers: weekly and monthly bars are built from it.
  intervals: [
    code(60, '1m'), code(120, '2m'), code(180, '3m'), code(300, '5m'), code(600, '10m'),
    code(900, '15m'), code(1800, '30m'), code(3600, '1h'), code(7200, '2h'),
    code(14400, '4h'), code(28800, '8h'), code(DAY, '1D'),
  ],
  liveMode: () => ({ kind: 'deriv-ws' }),
  // Daily history reaches back about a year.
  windowedHistory: true,

  async fetchBars({ symbol, interval, limit, before }) {
    checkSymbol(symbol);
    const granularity = Number(interval);
    const size = Math.min(limit, PAGE);
    const count = Math.max(size, 50);
    const end = before ? before - 1 : undefined;

    const ask = async (query: Record<string, unknown>, reach: number) => {
      await take(limits.all);
      if (reach < Date.now() / 1000 - OLD_HISTORY) await take(limits.old);
      const message = await derivSocket.request(query).catch((error) => remember(symbol, error));
      return parseDerivCandles(message.candles).filter((c) => !before || c.time < before);
    };

    const latest = (end ?? Date.now() / 1000) - count * granularity;
    const bars = await ask(candleRequest({ symbol, granularity, count, end }), latest);
    if (bars.length) return { bars: bars.slice(-size), hasMore: true };
    if (!before) return { bars: [], hasMore: false };

    // Nothing by count: the page may lie inside a market closure, or older bars
    // may only be reachable with the window stated outright.
    const { adjust_start_time: _, ...plain } = candleRequest({ symbol, granularity, count, end });
    const start = Math.max(0, before - Math.max(count * granularity * 2, CLOSURE_REACH));
    const older = await ask({ ...plain, start }, start).catch((error) => {
      // Deriv answering with an error here means there is nothing older to give;
      // a lost connection or a rate limit is passed on so it can be retried.
      if (error instanceof MarketError && error.message.startsWith('Deriv: ') && error.code !== 'rate_limited') return [];
      throw error;
    });
    return { bars: older.slice(-size), hasMore: older.length > 0 };
  },

  async fetchQuotes(symbols) {
    const now = Date.now();
    for (const [symbol, state] of quoteStates) {
      if (now - state.asked > QUOTE_IDLE_MS) drop(symbol);
    }
    return Promise.all(
      symbols.map(async ({ id, code: symbol }): Promise<Quote> => {
        const empty = { symbol: id, price: null, change: null, changePercent: null, bid: null, ask: null, source: 'deriv' as const };
        try {
          checkSymbol(symbol);
          const state = await quoteState(symbol).catch((error) => remember(symbol, error));
          const last = state.days[state.days.length - 1];
          const previous = state.days[state.days.length - 2];
          if (!last) return { ...empty, error: 'No data' };
          const base = previous?.close ?? null;
          return {
            ...empty,
            price: last.close,
            change: base === null ? null : last.close - base,
            changePercent: base ? ((last.close - base) / base) * 100 : null,
            bid: state.bid,
            ask: state.ask,
          };
        } catch (error) {
          return { ...empty, error: error instanceof Error ? error.message : 'Unavailable' };
        }
      }),
    );
  },
};
