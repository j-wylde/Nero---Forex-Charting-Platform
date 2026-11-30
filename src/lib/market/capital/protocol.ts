/**
 * Message formats of the Capital.com public API (https://open-api.capital.com/).
 * Charts use bid prices, in history and live alike.
 */
import type { Candle, Category, Tick } from '../types';

export const CAPITAL_LIVE_URL = 'https://api-capital.backend-capital.com';
export const CAPITAL_DEMO_URL = 'https://demo-api-capital.backend-capital.com';
export const CAPITAL_STREAM_URL = 'wss://api-streaming-capital.backend-capital.com/connect';

/** Documented limits: 1000 prices a request, 40 instruments a stream. */
export const CAPITAL_MAX_PRICES = 1000;
export const CAPITAL_MAX_STREAMED = 40;

export const CAPITAL_RESOLUTIONS = [
  { code: 'MINUTE', timeframe: '1m', seconds: 60 },
  { code: 'MINUTE_5', timeframe: '5m', seconds: 300 },
  { code: 'MINUTE_15', timeframe: '15m', seconds: 900 },
  { code: 'MINUTE_30', timeframe: '30m', seconds: 1800 },
  { code: 'HOUR', timeframe: '1h', seconds: 3600 },
  { code: 'HOUR_4', timeframe: '4h', seconds: 14_400 },
  { code: 'DAY', timeframe: '1D', seconds: 86_400 },
  { code: 'WEEK', timeframe: '1W', seconds: 604_800 },
] as const;

const DAY = 86_400;
/** A forex day opens at 21:00 or 22:00 UTC and belongs to the next date. */
export const SESSION_SHIFT = 3 * 3600;

/** Daily and weekly bars are dated by their trading day, at 00:00 UTC. */
export const tradingDay = (time: number) => Math.floor((time + SESSION_SHIFT) / DAY) * DAY;

const isDayBased = (resolution: string) => resolution === 'DAY' || resolution === 'WEEK';

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => Boolean(value) && typeof value === 'object';
const num = (value: unknown): number =>
  value === null || value === undefined || value === '' ? Number.NaN : Number(value);
const bid = (value: unknown) => (isRow(value) ? num(value.bid) : Number.NaN);

/** Rows from GET /prices/{epic}. Malformed rows become NaN, so they are counted and rejected. */
export function parseCapitalPrices(rows: unknown, resolution: string): Candle[] {
  if (!Array.isArray(rows)) return [];
  return rows.filter(isRow).map((row) => {
    const stamp = String(row.snapshotTimeUTC ?? '');
    const time = Math.floor(Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(stamp) ? stamp : `${stamp}Z`) / 1000);
    return {
      time: isDayBased(resolution) ? tradingDay(time) : time,
      open: bid(row.openPrice),
      high: bid(row.highPrice),
      low: bid(row.lowPrice),
      close: bid(row.closePrice),
      // Capital.com reports the number of price changes, not traded size.
      volume: num(row.lastTradedVolume) || 0,
    };
  });
}

/** Date format the prices endpoint expects, in UTC. */
export const capitalDate = (time: number) => new Date(time * 1000).toISOString().slice(0, 19);

const seconds = (stamp: number) => Math.floor(stamp > 1e11 ? stamp / 1000 : stamp);

export type CapitalEvent =
  | { kind: 'bar'; epic: string; resolution: string; bar: Candle }
  | { kind: 'quote'; epic: string; tick: Tick }
  | { kind: 'ack'; destination: string; ok: boolean; error?: string };

/** One websocket message, or null for anything the app does not use. */
export function parseCapitalMessage(raw: string): CapitalEvent | null {
  let message: Row;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isRow(parsed)) return null;
    message = parsed;
  } catch {
    return null;
  }
  const destination = String(message.destination ?? '');
  const payload = isRow(message.payload) ? message.payload : {};
  if (destination === 'quote') {
    const price = num(payload.bid);
    const time = num(payload.timestamp);
    if (!Number.isFinite(price) || !Number.isFinite(time)) return null;
    const ask = num(payload.ofr);
    return {
      kind: 'quote',
      epic: String(payload.epic),
      tick: { time: seconds(time), price, bid: price, ask: Number.isFinite(ask) ? ask : null },
    };
  }
  if (destination === 'ohlc.event') {
    // A second event carries ask prices; the chart is drawn from bids only.
    if (String(payload.priceType ?? 'bid').toLowerCase() !== 'bid') return null;
    const resolution = String(payload.resolution);
    const stamp = seconds(num(payload.t));
    const bar = {
      time: isDayBased(resolution) ? tradingDay(stamp) : stamp,
      open: num(payload.o),
      high: num(payload.h),
      low: num(payload.l),
      close: num(payload.c),
      volume: 0,
    };
    if (![bar.time, bar.open, bar.high, bar.low, bar.close].every(Number.isFinite)) return null;
    return { kind: 'bar', epic: String(payload.epic), resolution, bar };
  }
  if (!destination) return null;
  const status = String(message.status ?? '');
  return {
    kind: 'ack',
    destination,
    ok: status === 'OK',
    error: status === 'OK' ? undefined : String(payload.errorCode ?? message.errorCode ?? status),
  };
}

const METALS = new Set(['GOLD', 'SILVER', 'PLATINUM', 'PALLADIUM']);

export function capitalCategory(instrumentType: string, epic: string): Category {
  const type = instrumentType.toUpperCase();
  if (type.includes('CRYPTO')) return 'crypto';
  if (type.includes('CURRENC')) return 'forex';
  if (type.includes('INDI')) return 'indices';
  if (type.includes('COMMODIT')) return METALS.has(epic) ? 'metals' : 'commodities';
  return 'stocks';
}

/** Decimal places implied by a smallest price step such as 0.00001. */
export function decimalsOf(step: number): number | null {
  if (!Number.isFinite(step) || step <= 0) return null;
  return Math.min(8, Math.max(0, Math.ceil(-Math.log10(step) - 1e-9)));
}
