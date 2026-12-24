import { describe, expect, it } from 'vitest';
import { flagFindings } from '@/lib/analysis/patterns/flags';
import { DEFAULT_SETTINGS, type AnalysisInput } from '@/lib/analysis/types';
import type { Candle } from '@/lib/market/types';
import { zigzag } from './fixtures/analysis';

const run = (candles: Candle[]) =>
  flagFindings({ candles, timeframeSeconds: 3600, forexDay: true } satisfies AnalysisInput, DEFAULT_SETTINGS);

/** Bars from closes; a bar's wick sticks out only on the side it moved toward, so turning prices are strict swings. */
function fromCloses(closes: number[], start = 0): Candle[] {
  return closes.map((close, i) => {
    const open = i === 0 ? close : closes[i - 1];
    const rising = close >= open;
    return { time: start + i * 3600, open, high: rising ? close + 0.5 : open, low: rising ? open : close - 0.5, close, volume: 10 };
  });
}
const quiet = Array.from({ length: 20 }, (_, i) => (i % 2 === 0 ? 100.2 : 100));
const POLE = [99, 101, 103, 105, 107, 109];
const FLAG = [108, 107.5, 107, 107.3, 106.6, 107, 106.5, 107, 106.8];
const mirror = (candles: Candle[]): Candle[] =>
  candles.map((c) => ({ ...c, open: 300 - c.open, close: 300 - c.close, high: 300 - c.low, low: 300 - c.high }));

describe('bull flag', () => {
  const candles = fromCloses([...quiet, ...POLE, ...FLAG]);

  it('finds a bull flag after a strong pole, fresh, lines are pole + top + bottom', () => {
    const found = run(candles);
    expect(found).toHaveLength(1);
    const f = found[0];
    expect(f.kind).toBe('bullFlag');
    expect(f.model).toBe('pattern');
    expect(f.direction).toBe('bullish');
    expect(f.state).toBe('fresh');
    expect(f.lines).toHaveLength(3);
    expect(f.levels.high).toBeGreaterThan(f.levels.low);
    expect(f.levels.poleEnd).toBeGreaterThan(f.levels.poleStart);
    expect(f.endTime).toBe(candles[candles.length - 1].time);
    expect(f.id).toBe(`pattern:bullFlag:${f.startTime}`);
    expect(f.confidence).toBe('medium');
    const [pole, top, bottom] = f.lines!;
    expect(pole.from.price).toBeLessThan(pole.to.price);
    expect(top.from.price).toBe(top.to.price);
    expect(bottom.from.price).toBe(bottom.to.price);
  });

  it('a close above the flag high makes it mitigated, high confidence', () => {
    const broken = fromCloses([...quiet, ...POLE, ...FLAG, 109.5]);
    const [f] = run(broken);
    expect(f.state).toBe('mitigated');
    expect(f.direction).toBe('bullish');
    expect(f.endTime).toBe(broken[broken.length - 1].time);
    expect(f.confidence).toBe('high');
    expect(f.reason).toMatch(/closed above/);
  });

  it('a retrace past 50% invalidates it', () => {
    const [f] = run(fromCloses([...quiet, ...POLE, ...FLAG, 103]));
    expect(f.state).toBe('invalidated');
    expect(f.confidence).toBe('low');
  });

  it('a pole smaller than 3 ATR gives nothing', () => {
    // The same shape as a flag (a rise, then a shallow sideways drift) but the rise is only about 2 ATR.
    const choppy = Array.from({ length: 20 }, (_, i) => (i % 2 === 0 ? 100.8 : 100));
    const small = fromCloses([...choppy, 99.6, 100, 100.4, 101.0, 100.95, 100.9, 100.95, 100.9, 100.95, 100.9, 100.95, 100.9]);
    expect(run(small)).toEqual([]);
  });

  it('a flag longer than 20 bars gives nothing', () => {
    const long = Array.from({ length: 22 }, (_, i) => (i % 2 === 0 ? 107 : 107.4));
    expect(run(fromCloses([...quiet, ...POLE, 108, ...long]))).toEqual([]);
  });

  it('a flag shorter than 5 bars is not reported yet', () => {
    expect(run(fromCloses([...quiet, ...POLE, 108, 107.5, 107, 107.3]))).toEqual([]);
  });
});

describe('bear flag', () => {
  it('is the mirror: bearish, fresh, then mitigated on a close below the flag low', () => {
    const base = mirror(fromCloses([...quiet, ...POLE, ...FLAG]));
    const [f] = run(base);
    expect(f.kind).toBe('bearFlag');
    expect(f.direction).toBe('bearish');
    expect(f.state).toBe('fresh');
    expect(f.levels.high).toBeGreaterThan(f.levels.low);
    expect(f.levels.poleStart).toBeGreaterThan(f.levels.poleEnd);
    const [g] = run(mirror(fromCloses([...quiet, ...POLE, ...FLAG, 109.5])));
    expect(g.state).toBe('mitigated');
    expect(g.direction).toBe('bearish');
  });
});

describe('guards', () => {
  it('0, 1, 2 swings, under 30 bars and a flat series give an empty list, no NaN', () => {
    expect(run([])).toEqual([]);
    expect(run(zigzag([100, 110]))).toEqual([]);
    expect(run(zigzag([100, 110, 100]))).toEqual([]);
    expect(run(fromCloses([...POLE, ...FLAG]))).toEqual([]);
    const flat: Candle[] = Array.from({ length: 80 }, (_, i) => ({ time: i * 3600, open: 100, high: 100, low: 100, close: 100, volume: 0 }));
    expect(run(flat)).toEqual([]);
  });

  it('every number in a finding is finite', () => {
    for (const f of run(fromCloses([...quiet, ...POLE, ...FLAG]))) {
      for (const v of Object.values(f.levels)) expect(Number.isFinite(v)).toBe(true);
      for (const l of f.lines ?? []) for (const v of [l.from.price, l.to.price, l.from.time, l.to.time]) expect(Number.isFinite(v)).toBe(true);
    }
  });
});
