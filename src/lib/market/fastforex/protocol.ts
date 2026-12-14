/**
 * Message formats of the FastForex API (https://www.fastforex.io/docs), read from
 * its published reference. Candles are built from the BID price and carry no
 * volume. Plans differ: see docs/data-providers.md for what needs which plan.
 */
import type { Candle, Category, Tick } from '../types';

export const FASTFOREX_API_URL = 'https://api.fastforex.io';
export const FASTFOREX_WS_URL = 'wss://fastforex.wsdx.io';

export const FASTFOREX_INTERVALS = [
  { code: 'PT1M', timeframe: '1m' },
  { code: 'PT1H', timeframe: '1h' },
  { code: 'P1D', timeframe: '1D' },
] as const;
export const INTERVAL_SECONDS: Record<string, number> = { PT1M: 60, PT1H: 3600, P1D: 86_400 };

/** The most points one time-series request returns. */
export const FASTFOREX_MAX_BARS = 100;
/** Pairs per quote request. */
export const FASTFOREX_QUOTE_BATCH = 10;
/** Symbols a standard plan may stream on one connection. */
export const FASTFOREX_STREAM_SYMBOLS = 5;

/** Metals are quoted and charted through their own endpoints. */
export const isMetal = (code: string) => /^X(AU|AG|PT|PD|CU|AL|NI|ZN|PB|SN)[A-Z]{3}$/.test(code);

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
/** FastForex sends prices as strings: both forms are read. */
const num = (value: unknown): number | null => {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
};

/** Seconds from a millisecond timestamp, or an ISO / "YYYY-MM-DD" date in UTC. */
export function parseTime(value: unknown): number | null {
  const n = num(value);
  if (n !== null) return Math.floor(n > 1e11 ? n / 1000 : n);
  if (typeof value === 'string') {
    const text = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value;
    const ms = Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(text) ? text : `${text.replace(' ', 'T')}Z`);
    if (Number.isFinite(ms)) return Math.floor(ms / 1000);
  }
  return null;
}

/** Candles from the OHLC time-series endpoints. Volume is always 0: FastForex has none. */
export function parseOhlc(body: unknown): { bars: Candle[]; rejected: number } {
  const rows = isRow(body) && Array.isArray(body.results) ? body.results : [];
  const bars: Candle[] = [];
  let rejected = 0;
  for (const row of rows) {
    const r = isRow(row) ? row : {};
    const time = parseTime(r.dtm);
    const open = num(r.o);
    const high = num(r.h);
    const low = num(r.l);
    const close = num(r.c);
    if (time === null || open === null || high === null || low === null || close === null || open <= 0 || high <= 0 || low <= 0 || close <= 0) {
      rejected += 1;
      continue;
    }
    bars.push({ time, open, high, low, close, volume: 0 });
  }
  return { bars, rejected };
}

export interface FastforexQuote { bid: number; ask: number | null; time: number | null }

/** Quotes keyed by symbol, from /fx/quote and /metals/quote. */
export function parseQuotes(body: unknown): Map<string, FastforexQuote> {
  const out = new Map<string, FastforexQuote>();
  const quotes = isRow(body) && isRow(body.quotes) ? body.quotes : {};
  for (const [symbol, value] of Object.entries(quotes)) {
    if (!isRow(value)) continue;
    const bid = num(value.bid);
    if (bid === null || bid <= 0) continue;
    const ask = num(value.ask);
    out.set(symbol.replace('/', ''), { bid, ask: ask !== null && ask > 0 ? ask : null, time: parseTime(value.tsp) });
  }
  return out;
}

export interface FastforexMarket { code: string; name: string; category: Category }

const CURRENCY_NAMES = new Intl.DisplayNames(['en'], { type: 'currency' });
const currencyName = (code: string) => {
  try {
    const name = CURRENCY_NAMES.of(code);
    return name && name !== code ? name : code;
  } catch {
    return code;
  }
};

/** Markets from GET /fx/pairs: an object keyed by "EUR/USD", each with `alt` "EURUSD". */
export function parsePairs(body: unknown): FastforexMarket[] {
  const pairs = isRow(body) && isRow(body.pairs) ? body.pairs : {};
  const out: FastforexMarket[] = [];
  for (const value of Object.values(pairs)) {
    if (!isRow(value) || typeof value.alt !== 'string' || typeof value.base !== 'string' || typeof value.quote !== 'string') continue;
    if (!/^[A-Z0-9]{6,12}$/.test(value.alt)) continue;
    out.push({ code: value.alt, name: `${currencyName(value.base)} / ${currencyName(value.quote)}`, category: 'forex' });
  }
  return out;
}

/** Metals from GET /metals/instruments: only plain spot prices in US dollars are listed. */
export function parseInstruments(body: unknown): FastforexMarket[] {
  const items = isRow(body) && isRow(body.instruments) ? body.instruments : {};
  const out: FastforexMarket[] = [];
  for (const [symbol, value] of Object.entries(items)) {
    if (!isRow(value) || !/^X[A-Z]{2}USD$/.test(symbol) || (typeof value.type === 'string' && value.type !== 'spot')) continue;
    out.push({ code: symbol, name: `${typeof value.name === 'string' ? value.name : symbol} / US Dollar`, category: 'metals' });
  }
  return out;
}

export type FastforexMessage =
  | { kind: 'connect' }
  | { kind: 'authed' }
  | { kind: 'tick'; symbol: string; tick: Tick }
  | { kind: 'error'; status: number; message: string }
  | { kind: 'other' };

/** One frame from the stream. Candles are bid-based, so the bid is the tick's price. */
export function parseStreamMessage(raw: string, now = Date.now()): FastforexMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRow(value)) return null;
  const status = num(value.status);
  if (value.op === 'price') {
    const bid = num(value.bid);
    if (typeof value.sym !== 'string' || bid === null || bid <= 0) return null;
    const ask = num(value.ask);
    const time = parseTime(value.tsp) ?? Math.floor(now / 1000);
    return { kind: 'tick', symbol: value.sym.replace('/', ''), tick: { time, price: bid, bid, ask: ask !== null && ask > 0 ? ask : null } };
  }
  if (status !== null && status >= 400) {
    const text = typeof value.message === 'string' ? value.message : typeof value.error === 'string' ? value.error : 'The stream reported an error';
    return { kind: 'error', status, message: text };
  }
  if (value.op === 'auth') return { kind: 'authed' };
  if (value.op === 'connect' || value.type === 'connect') return { kind: 'connect' };
  return { kind: 'other' };
}
