/**
 * Message formats of Deriv's public market-data websocket. Shared by the server
 * (history and quotes) and the browser (live bars). No key or login is used.
 * https://developers.deriv.com/docs/data/ticks-history/
 */
import type { Candle, Tick } from '../types';

export const DERIV_WS_URL = 'wss://api.derivws.com/trading/v1/options/ws/public';

export interface DerivMessage {
  msg_type?: string;
  req_id?: number;
  error?: { code?: string; message?: string };
  candles?: unknown;
  ohlc?: unknown;
  tick?: unknown;
  subscription?: { id?: string };
}

export function parseDerivMessage(raw: string): DerivMessage | null {
  try {
    const message = JSON.parse(raw) as unknown;
    return message && typeof message === 'object' ? (message as DerivMessage) : null;
  } catch {
    return null;
  }
}

/** Prices arrive as numbers in history and may be strings in stream updates. */
function num(value: unknown): number {
  return value === null || value === undefined || value === '' ? Number.NaN : Number(value);
}

type Row = Record<string, unknown>;

const isRow = (value: unknown): value is Row => Boolean(value) && typeof value === 'object';

function toCandle(row: Row, time: unknown): Candle {
  return {
    time: Math.floor(num(time)),
    open: num(row.open),
    high: num(row.high),
    low: num(row.low),
    close: num(row.close),
    // Deriv publishes no volume for any market.
    volume: 0,
  };
}

/** Rows that are malformed are kept as NaN so that normalisation counts and rejects them. */
export function parseDerivCandles(rows: unknown): Candle[] {
  return Array.isArray(rows) ? rows.filter(isRow).map((row) => toCandle(row, row.epoch)) : [];
}

/** A live candle update. `open_time` is the bar's time; `epoch` is the tick's. */
export function parseDerivOhlc(ohlc: unknown): Candle | null {
  if (!isRow(ohlc)) return null;
  const candle = toCandle(ohlc, ohlc.open_time);
  return [candle.time, candle.open, candle.high, candle.low, candle.close].every(Number.isFinite) ? candle : null;
}

export function parseDerivTick(tick: unknown): (Tick & { bid: number | null; ask: number | null }) | null {
  if (!isRow(tick)) return null;
  const price = num(tick.quote);
  const time = num(tick.epoch);
  if (!Number.isFinite(price) || !Number.isFinite(time)) return null;
  const bid = num(tick.bid);
  const ask = num(tick.ask);
  return { time: Math.floor(time), price, bid: Number.isFinite(bid) ? bid : null, ask: Number.isFinite(ask) ? ask : null };
}

export interface CandleRequestOptions {
  symbol: string;
  /** Bar length in seconds; 86400 is the largest Deriv offers. */
  granularity: number;
  count: number;
  /** Latest time to include; omitted means now. */
  end?: number;
  subscribe?: boolean;
}

export function candleRequest({ symbol, granularity, count, end, subscribe }: CandleRequestOptions) {
  return {
    ticks_history: symbol,
    style: 'candles',
    granularity,
    count,
    end: end === undefined ? 'latest' : String(end),
    // Moves the window back when it would fall entirely inside a closed market.
    adjust_start_time: 1,
    ...(subscribe ? { subscribe: 1 } : {}),
  };
}
