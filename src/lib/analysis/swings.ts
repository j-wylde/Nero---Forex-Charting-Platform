import type { Candle } from '@/lib/market/types';

export interface Swing {
  index: number;
  time: number;
  price: number;
  type: 'high' | 'low';
}

/** Wilder's average true range. NaN until `period` bars exist. */
export function atr(candles: Candle[], period = 14): number[] {
  const out: number[] = new Array(candles.length).fill(Number.NaN);
  let sum = 0;
  let value = 0;
  for (let i = 0; i < candles.length; i += 1) {
    const c = candles[i];
    const range = i === 0 ? c.high - c.low : Math.max(c.high - c.low, Math.abs(c.high - candles[i - 1].close), Math.abs(c.low - candles[i - 1].close));
    if (i < period) {
      sum += range;
      if (i === period - 1) {
        value = sum / period;
        out[i] = value;
      }
    } else {
      value = (value * (period - 1) + range) / period;
      out[i] = value;
    }
  }
  return out;
}

/**
 * Swing highs and lows: a bar whose high (low) is strictly above (below) the `strength`
 * bars on each side. A swing at bar i is only known once bar i + strength has closed, so a
 * later bar can never change an earlier answer.
 */
export function swingPoints(candles: Candle[], strength: number): Swing[] {
  const swings: Swing[] = [];
  for (let i = strength; i < candles.length - strength; i += 1) {
    let high = true;
    let low = true;
    for (let k = 1; k <= strength && (high || low); k += 1) {
      if (candles[i].high <= candles[i - k].high || candles[i].high <= candles[i + k].high) high = false;
      if (candles[i].low >= candles[i - k].low || candles[i].low >= candles[i + k].low) low = false;
    }
    if (high) swings.push({ index: i, time: candles[i].time, price: candles[i].high, type: 'high' });
    if (low) swings.push({ index: i, time: candles[i].time, price: candles[i].low, type: 'low' });
  }
  return swings;
}
