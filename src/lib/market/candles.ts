import type { Candle, Tick } from './types';
import { bucketStart, nextBarTime, type Timeframe } from './timeframes';

export function isValidCandle(c: Candle): boolean {
  const values = [c.time, c.open, c.high, c.low, c.close, c.volume];
  if (!values.every(Number.isFinite)) return false;
  if (c.time <= 0 || c.volume < 0) return false;
  return c.high >= Math.max(c.open, c.close, c.low) && c.low <= Math.min(c.open, c.close);
}

/**
 * Sorts ascending, removes duplicate timestamps (later rows win) and drops
 * malformed rows. Gaps are left as gaps: no candle is ever invented.
 */
export function normalizeCandles(rows: Candle[]): { candles: Candle[]; rejected: number } {
  const byTime = new Map<number, Candle>();
  let rejected = 0;
  for (const row of rows) {
    if (isValidCandle(row)) byTime.set(row.time, row);
    else rejected += 1;
  }
  const candles = [...byTime.values()].sort((a, b) => a.time - b.time);
  return { candles, rejected };
}

/** Merges two ascending series. Rows from `incoming` replace same-time rows. */
export function mergeCandles(base: Candle[], incoming: Candle[]): Candle[] {
  if (incoming.length === 0) return base;
  if (base.length === 0) return incoming.slice();
  const out: Candle[] = [];
  let i = 0;
  let j = 0;
  while (i < base.length || j < incoming.length) {
    const a = base[i];
    const b = incoming[j];
    if (b === undefined || (a !== undefined && a.time < b.time)) {
      out.push(a);
      i += 1;
    } else {
      if (a !== undefined && a.time === b.time) i += 1;
      out.push(b);
      j += 1;
    }
  }
  return out;
}

function combine(time: number, parts: Candle[]): Candle {
  let high = -Infinity;
  let low = Infinity;
  let volume = 0;
  for (const part of parts) {
    if (part.high > high) high = part.high;
    if (part.low < low) low = part.low;
    volume += part.volume;
  }
  return { time, open: parts[0].open, high, low, close: parts[parts.length - 1].close, volume };
}

/** Builds larger bars from an ascending series of smaller ones. */
export function aggregateCandles(source: Candle[], target: Timeframe): Candle[] {
  const out: Candle[] = [];
  let parts: Candle[] = [];
  let bucket = Number.NaN;
  for (const candle of source) {
    const start = bucketStart(candle.time, target);
    if (start !== bucket) {
      if (parts.length) out.push(combine(bucket, parts));
      bucket = start;
      parts = [];
    }
    parts.push(candle);
  }
  if (parts.length) out.push(combine(bucket, parts));
  return out;
}

/**
 * Applies live provider-interval bars to an aggregated series. It keeps the
 * parts of the forming bucket so repeated updates never double-count volume.
 */
export class LiveAggregator {
  private parts = new Map<number, Candle>();
  private bucket = Number.NaN;

  constructor(
    private target: Timeframe,
    seed: Candle[] = [],
  ) {
    for (const part of seed) this.push(part);
  }

  /** Returns the updated aggregated bar, or null if the update is stale. */
  push(part: Candle): Candle | null {
    const start = bucketStart(part.time, this.target);
    if (start < this.bucket) return null;
    if (start !== this.bucket) {
      this.bucket = start;
      this.parts.clear();
    }
    this.parts.set(part.time, part);
    const ordered = [...this.parts.values()].sort((a, b) => a.time - b.time);
    return combine(start, ordered);
  }
}

/**
 * Applies one price tick to the newest bar. Bar boundaries follow the newest
 * provider bar, which preserves provider alignment (e.g. 17:00 New York).
 * Volume is left to the periodic reconciliation with provider history.
 */
export function applyTick(
  last: Candle,
  tick: Tick,
  tf: Timeframe,
  aggregated: boolean,
): Candle | null {
  if (tick.time < last.time || !Number.isFinite(tick.price)) return null;
  let open = last.time;
  let next = nextBarTime(open, tf);
  if (tick.time >= next) {
    if (aggregated) {
      open = bucketStart(tick.time, tf);
    } else if (tf.unit === 'M') {
      while (tick.time >= next) {
        open = next;
        next = nextBarTime(open, tf);
      }
    } else {
      const size = next - last.time;
      open = last.time + Math.floor((tick.time - last.time) / size) * size;
    }
  }
  const { price } = tick;
  if (open === last.time) {
    return {
      ...last,
      high: Math.max(last.high, price),
      low: Math.min(last.low, price),
      close: price,
    };
  }
  return { time: open, open: price, high: price, low: price, close: price, volume: 0 };
}
