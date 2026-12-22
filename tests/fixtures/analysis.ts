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

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round = (n: number) => Math.round(n * 10000) / 10000;

/**
 * Seeded random walk with occasional bursts and small gaps, so every analysis module has
 * something to find. TEST DATA ONLY: never imported by app code, never shown as market data.
 */
export function randomWalk(count: number, seed = 7, start = 100, step = 3600): Candle[] {
  const next = rng(seed);
  let price = start;
  const out: Candle[] = [];
  for (let i = 0; i < count; i += 1) {
    const burst = next() < 0.08 ? 4 : 1;
    const open = price;
    const close = open + (next() - 0.5) * 2 * burst;
    const high = Math.max(open, close) + next() * 0.6;
    const low = Math.min(open, close) - next() * 0.6;
    out.push({ time: i * step, open: round(open), high: round(high), low: round(low), close: round(close), volume: 10 });
    price = close + (next() - 0.5) * 0.2;
  }
  return out;
}
