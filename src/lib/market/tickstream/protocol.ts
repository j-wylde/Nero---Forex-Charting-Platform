/**
 * Message formats of the tick-stream API (https://tick-stream.xyz/docs).
 * It serves futures as raw trades, not candles, so bars are built here from the
 * trades. Prices are the actual traded prices of the front-month contract, which
 * rolls without back-adjustment (each roll leaves a gap).
 */
import type { Candle, Tick } from '../types';

export const TICKSTREAM_API_URL = 'https://api.tick-stream.xyz/v1';
export const TICKSTREAM_STREAM_URL = 'wss://stream.tick-stream.xyz/v1/stream';

/** The /ticks endpoint returns at most this many trades a request. */
export const TICKSTREAM_MAX_TICKS = 100_000;
/** Seconds of trades the free plan keeps. Longer plans set TICKSTREAM_HISTORY_DAYS. */
export const TICKSTREAM_FREE_HISTORY_DAYS = 7;
/** The free plan's prices are 15 minutes old. */
export const TICKSTREAM_FREE_DELAY = 15 * 60;
/** Symbols a free connection may subscribe to. */
export const TICKSTREAM_FREE_SYMBOLS = 10;

export type TickstreamPlan = 'free' | 'realtime';

export interface Trade { ts: number; price: number; size: number }

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const finite = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** Trades from GET /ticks, oldest first. `ts` becomes whole seconds; malformed rows are dropped and counted. */
export function parseTrades(body: unknown): { trades: Trade[]; truncated: boolean; rejected: number } {
  const rows = isRow(body) && Array.isArray(body.ticks) ? body.ticks : [];
  const trades: Trade[] = [];
  let rejected = 0;
  for (const row of rows) {
    const ts = isRow(row) ? finite(row.ts) : null;
    const price = isRow(row) ? finite(row.price) : null;
    if (ts === null || price === null || price <= 0) {
      rejected += 1;
      continue;
    }
    trades.push({ ts: ts / 1_000_000, price, size: Math.max(0, finite((row as Row).size) ?? 0) });
  }
  trades.sort((a, b) => a.ts - b.ts);
  return { trades, truncated: isRow(body) && body.truncated === true, rejected };
}

/** One-minute bars from trades. A minute with no trade has no bar: nothing is filled in. */
export function barsFromTrades(trades: readonly Trade[], seconds = 60): Candle[] {
  const bars: Candle[] = [];
  for (const { ts, price, size } of trades) {
    const time = Math.floor(ts / seconds) * seconds;
    const last = bars[bars.length - 1];
    if (last && last.time === time) {
      last.high = Math.max(last.high, price);
      last.low = Math.min(last.low, price);
      last.close = price;
      last.volume += size;
    } else {
      bars.push({ time, open: price, high: price, low: price, close: price, volume: size });
    }
  }
  return bars;
}

export interface TickstreamQuote { price: number | null; bid: number | null; ask: number | null }

export function parseQuote(body: unknown): TickstreamQuote {
  if (!isRow(body)) return { price: null, bid: null, ask: null };
  return { price: finite(body.price), bid: finite(body.bid), ask: finite(body.ask) };
}

export type TickstreamMessage =
  | { kind: 'tick'; symbol: string; tick: Tick }
  | { kind: 'welcome' }
  | { kind: 'ping' }
  | { kind: 'error'; code: string; message: string }
  | { kind: 'other' };

/** One frame from the stream. Index and ETF quotes (size 0) are still prices. */
export function parseStreamMessage(raw: string): TickstreamMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRow(value)) return null;
  switch (value.type) {
    case 'tick': {
      const price = finite(value.price);
      const ts = finite(value.tsu) !== null ? finite(value.tsu)! / 1_000_000 : finite(value.ts);
      if (typeof value.symbol !== 'string' || price === null || price <= 0 || ts === null) return null;
      return { kind: 'tick', symbol: value.symbol, tick: { time: Math.floor(ts), price, bid: null, ask: null } };
    }
    case 'welcome': return { kind: 'welcome' };
    case 'ping': return { kind: 'ping' };
    case 'error': {
      const error = isRow(value.error) ? value.error : {};
      return { kind: 'error', code: String(error.code ?? ''), message: String(error.message ?? 'The stream reported an error') };
    }
    default: return { kind: 'other' };
  }
}

/** Futures offered by tick-stream's live stream (FDAX is historical-only there and left out). */
export const FUTURES: readonly { root: string; name: string; category: 'indices' | 'commodities' | 'metals' | 'forex' | 'crypto' | 'futures'; precision: number }[] = [
  { root: 'ES', name: 'E-mini S&P 500', category: 'indices', precision: 2 },
  { root: 'NQ', name: 'E-mini Nasdaq-100', category: 'indices', precision: 2 },
  { root: 'YM', name: 'E-mini Dow', category: 'indices', precision: 0 },
  { root: 'RTY', name: 'E-mini Russell 2000', category: 'indices', precision: 1 },
  { root: 'EMD', name: 'E-mini S&P MidCap 400', category: 'indices', precision: 1 },
  { root: 'MES', name: 'Micro E-mini S&P 500', category: 'indices', precision: 2 },
  { root: 'MNQ', name: 'Micro E-mini Nasdaq-100', category: 'indices', precision: 2 },
  { root: 'MYM', name: 'Micro E-mini Dow', category: 'indices', precision: 0 },
  { root: 'M2K', name: 'Micro E-mini Russell 2000', category: 'indices', precision: 1 },
  { root: 'ZN', name: '10-Year T-Note', category: 'futures', precision: 3 },
  { root: 'ZB', name: '30-Year T-Bond', category: 'futures', precision: 2 },
  { root: 'ZF', name: '5-Year T-Note', category: 'futures', precision: 4 },
  { root: 'ZT', name: '2-Year T-Note', category: 'futures', precision: 4 },
  { root: 'UB', name: 'Ultra T-Bond', category: 'futures', precision: 2 },
  { root: 'TN', name: 'Ultra 10-Year T-Note', category: 'futures', precision: 3 },
  { root: 'ZQ', name: '30-Day Fed Funds', category: 'futures', precision: 4 },
  { root: 'SR3', name: '3-Month SOFR', category: 'futures', precision: 4 },
  { root: 'CL', name: 'Crude Oil (WTI)', category: 'commodities', precision: 2 },
  { root: 'MCL', name: 'Micro WTI Crude Oil', category: 'commodities', precision: 2 },
  { root: 'NG', name: 'Natural Gas (Henry Hub)', category: 'commodities', precision: 3 },
  { root: 'MNG', name: 'Micro Henry Hub Natural Gas', category: 'commodities', precision: 3 },
  { root: 'RB', name: 'RBOB Gasoline', category: 'commodities', precision: 4 },
  { root: 'HO', name: 'NY Harbor ULSD', category: 'commodities', precision: 4 },
  { root: 'BZ', name: 'Brent Crude Oil', category: 'commodities', precision: 2 },
  { root: 'QM', name: 'E-mini Crude Oil', category: 'commodities', precision: 3 },
  { root: 'GC', name: 'Gold', category: 'metals', precision: 1 },
  { root: 'MGC', name: 'Micro Gold', category: 'metals', precision: 1 },
  { root: 'SI', name: 'Silver', category: 'metals', precision: 3 },
  { root: 'SIL', name: 'Silver (1,000 oz)', category: 'metals', precision: 3 },
  { root: 'HG', name: 'Copper', category: 'commodities', precision: 4 },
  { root: 'MHG', name: 'Micro Copper', category: 'commodities', precision: 4 },
  { root: 'PL', name: 'Platinum', category: 'metals', precision: 1 },
  { root: 'PA', name: 'Palladium', category: 'metals', precision: 1 },
  { root: '6E', name: 'Euro FX', category: 'forex', precision: 5 },
  { root: '6B', name: 'British Pound', category: 'forex', precision: 4 },
  { root: '6J', name: 'Japanese Yen', category: 'forex', precision: 7 },
  { root: '6A', name: 'Australian Dollar', category: 'forex', precision: 5 },
  { root: '6C', name: 'Canadian Dollar', category: 'forex', precision: 5 },
  { root: '6S', name: 'Swiss Franc', category: 'forex', precision: 5 },
  { root: '6N', name: 'New Zealand Dollar', category: 'forex', precision: 5 },
  { root: 'BTC', name: 'Bitcoin', category: 'crypto', precision: 0 },
  { root: 'MBT', name: 'Micro Bitcoin', category: 'crypto', precision: 0 },
  { root: 'ETH', name: 'Ether', category: 'crypto', precision: 1 },
  { root: 'MET', name: 'Micro Ether', category: 'crypto', precision: 1 },
];
