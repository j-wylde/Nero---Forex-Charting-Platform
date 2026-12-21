import type { Candle } from '@/lib/market/types';

/**
 * Test-only candle builders for the analysis tests. Hand-written numbers with a known answer:
 * never imported by app code and never shown as market data.
 */
export function series(spec: Array<[open: number, high: number, low: number, close: number]>, start = 0, step = 3600): Candle[] {
  return spec.map(([open, high, low, close], i) => ({ time: start + i * step, open, high, low, close, volume: 10 }));
}

/** Bars whose highs are given; each bar is one unit tall and closes in the middle. */
export function fromHighs(highs: number[], start = 0, step = 3600): Candle[] {
  return series(highs.map((h) => [h - 0.5, h, h - 1, h - 0.5]), start, step);
}
