import type { Candle } from '@/lib/market/types';
import type { PatternLine } from '../types';

export interface Point {
  time: number;
  price: number;
}

/**
 * Least-squares line through the points, drawn from the first point's time to the last. Null when
 * there are fewer than two points, every point is at the same time, or any value is not finite.
 */
export function fitLine(points: Point[]): PatternLine | null {
  if (points.length < 2 || points.some((p) => !Number.isFinite(p.time) || !Number.isFinite(p.price))) return null;
  const n = points.length;
  const meanT = points.reduce((s, p) => s + p.time, 0) / n;
  const meanP = points.reduce((s, p) => s + p.price, 0) / n;
  let num = 0;
  let den = 0;
  for (const p of points) {
    num += (p.time - meanT) * (p.price - meanP);
    den += (p.time - meanT) ** 2;
  }
  if (!(den > 0)) return null;
  const slope = num / den;
  const at = (time: number) => meanP + slope * (time - meanT);
  const first = Math.min(...points.map((p) => p.time));
  const last = Math.max(...points.map((p) => p.time));
  return { from: { time: first, price: at(first) }, to: { time: last, price: at(last) } };
}

/** The line's price at `time`, extended past its ends. NaN for a zero-length line. */
export function priceAt(line: PatternLine, time: number): number {
  const span = line.to.time - line.from.time;
  if (!(span !== 0)) return Number.NaN;
  return line.from.price + ((line.to.price - line.from.price) * (time - line.from.time)) / span;
}

/** Price change per bar along the line. */
export function slopePerBar(line: PatternLine, barSeconds: number): number {
  const span = line.to.time - line.from.time;
  return span === 0 ? Number.NaN : ((line.to.price - line.from.price) / span) * barSeconds;
}

/** Index of the first bar from `from` on that closes above (or below) `priceOf(bar.time)`, or -1. */
export function firstCloseBeyond(candles: Candle[], from: number, side: 'above' | 'below', priceOf: (time: number) => number): number {
  for (let i = Math.max(0, from); i < candles.length; i += 1) {
    const edge = priceOf(candles[i].time);
    if (side === 'above' ? candles[i].close > edge : candles[i].close < edge) return i;
  }
  return -1;
}
