/**
 * Message formats of the BiQuote API (https://biquote.io/docs/), read from its
 * published reference. No key is needed. Prices come from a MetaTrader broker
 * feed (CFD pricing), not an exchange. Candles are built from the mid price.
 */
import type { Candle, Category } from '../types';

export const BIQUOTE_API_URL = 'https://biquote.io';

/** Intervals the OHLC endpoint offers. BiQuote keeps only a rolling window of each. */
export const BIQUOTE_INTERVALS = [
  { code: '1m', timeframe: '1m' },
  { code: '5m', timeframe: '5m' },
  { code: '15m', timeframe: '15m' },
  { code: '30m', timeframe: '30m' },
  { code: '1h', timeframe: '1h' },
  { code: '4h', timeframe: '4h' },
  { code: '1d', timeframe: '1D' },
] as const;

/** The most bars one OHLC request returns. */
export const BIQUOTE_MAX_BARS = 1000;
/** Symbols per batch quote request. */
export const BIQUOTE_BATCH = 50;

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const finite = (value: unknown): number | null => {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
};

/** Seconds from a number (seconds or milliseconds), a numeric string or an ISO date. Null if unreadable. */
export function parseTime(value: unknown): number | null {
  const n = finite(value);
  if (n !== null) return n > 1e11 ? Math.floor(n / 1000) : Math.floor(n);
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    if (Number.isFinite(ms)) return Math.floor(ms / 1000);
  }
  return null;
}

/** Candles from GET /api/{symbol}/ohlc. Malformed rows are counted, never repaired. */
export function parseOhlc(body: unknown): { bars: Candle[]; rejected: number } {
  const rows = isRow(body) && Array.isArray(body.bars) ? body.bars : [];
  const bars: Candle[] = [];
  let rejected = 0;
  for (const row of rows) {
    const r = isRow(row) ? row : {};
    const time = parseTime(r.openTime);
    const open = finite(r.open);
    const high = finite(r.high);
    const low = finite(r.low);
    const close = finite(r.close);
    if (time === null || open === null || high === null || low === null || close === null || open <= 0 || high <= 0 || low <= 0 || close <= 0) {
      rejected += 1;
      continue;
    }
    // `volume` is zero for FX and CFD feeds; the tick count is the useful figure.
    const volume = Math.max(0, finite(r.tickVolume) ?? finite(r.volume) ?? 0);
    bars.push({ time, open, high, low, close, volume });
  }
  return { bars, rejected };
}

export interface BiquoteQuote {
  symbol: string;
  /** The mid price, which BiQuote says to use as the price. */
  price: number;
  bid: number | null;
  ask: number | null;
  /** Quote time, seconds. */
  time: number | null;
  /** Percent change on the day as BiQuote reports it. */
  dayPercent: number | null;
  stale: boolean;
  marketState: string;
}

export function parseQuote(row: unknown): BiquoteQuote | null {
  if (!isRow(row) || typeof row.symbol !== 'string') return null;
  const bid = finite(row.bid);
  const ask = finite(row.ask);
  const mid = finite(row.mid) ?? (bid !== null && ask !== null ? (bid + ask) / 2 : bid);
  if (mid === null || mid <= 0) return null;
  return {
    symbol: row.symbol,
    price: mid,
    bid: bid !== null && bid > 0 ? bid : null,
    ask: ask !== null && ask > 0 ? ask : null,
    time: parseTime(row.timestamp),
    dayPercent: finite(row.dayDiffPercent),
    stale: row.stale === true,
    marketState: typeof row.marketState === 'string' ? row.marketState : '',
  };
}

/** Quotes from GET /api/latest: an array, or an object holding one. */
export function parseQuotes(body: unknown): BiquoteQuote[] {
  const rows = Array.isArray(body)
    ? body
    : isRow(body) ? (Object.values(body).find(Array.isArray) as unknown[] | undefined) ?? [] : [];
  return rows.flatMap((row) => parseQuote(row) ?? []);
}

export interface BiquoteSymbol { name: string; description: string; type: string }

/** The catalogue from GET /api/symbols, an array or an object holding one. */
export function parseSymbols(body: unknown): BiquoteSymbol[] {
  const rows = Array.isArray(body)
    ? body
    : isRow(body) ? (Object.values(body).find(Array.isArray) as unknown[] | undefined) ?? [] : [];
  return rows.flatMap((row) => {
    if (!isRow(row) || typeof row.name !== 'string' || !row.name) return [];
    return [{
      name: row.name,
      description: typeof row.description === 'string' ? row.description : '',
      type: typeof row.type === 'string' ? row.type : '',
    }];
  });
}

const METAL = /^X(AU|AG|PT|PD)[A-Z]{3}$/;

export function biquoteCategory(type: string, name: string): Category {
  if (METAL.test(name)) return 'metals';
  switch (type.toLowerCase()) {
    case 'forex': return 'forex';
    case 'stock': return 'stocks';
    case 'crypto': return 'crypto';
    case 'index': return 'indices';
    default: return 'commodities';
  }
}

/** A price scale guess: BiQuote's list gives no decimal places. */
export function biquotePrecision(category: Category, name: string): number {
  if (category === 'forex') return /JPY$|HUF$|THB$/.test(name) ? 3 : 5;
  if (category === 'metals') return 3;
  if (category === 'commodities') return 3;
  return 2;
}
