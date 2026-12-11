import { describe, expect, it } from 'vitest';
import { autoBoxSize, CHART_TYPES, heikinAshi, kagi, lineBreak, pointAndFigure, rangeBars, renko, transformCandles } from '@/lib/charttypes/transforms';
import type { Candle } from '@/lib/market/types';
import fixture from './fixtures/candles.json';

const closes = (...values: number[]): Candle[] =>
  values.map((v, i) => ({ time: 1000 + i * 60, open: v, high: v, low: v, close: v, volume: 1 }));
const body = (bars: Candle[]) => bars.map((b) => [b.open, b.close]);
const increasing = (bars: Candle[]) => bars.every((b, i) => i === 0 || b.time > bars[i - 1].time);

describe('chart type transformations', () => {
  it('Heikin Ashi', () => {
    const out = heikinAshi([
      { time: 1, open: 10, high: 14, low: 8, close: 12, volume: 1 },
      { time: 2, open: 12, high: 16, low: 11, close: 15, volume: 1 },
    ]);
    expect(out[0]).toMatchObject({ open: 11, close: 11, high: 14, low: 8 });
    expect(out[1]).toMatchObject({ open: 11, close: 13.5, high: 16, low: 11 });
  });

  it('Renko needs two boxes to reverse', () => {
    expect(body(renko(closes(100, 103, 102, 101.2), 1))).toEqual([[100, 101], [101, 102], [102, 103]]);
    // A two-box fall from the brick top starts a reversal brick one box down.
    expect(body(renko(closes(100, 103, 101), 1)).slice(3)).toEqual([[102, 101]]);
    expect(body(renko(closes(100, 97), 1))).toEqual([[100, 99], [99, 98], [98, 97]]);
  });

  it('Renko stays on the grid with small box sizes', () => {
    const bricks = renko(closes(1.1, 1.1005, 1.101), 0.0005);
    expect(bricks).toHaveLength(2);
    expect(bricks[1].close).toBeCloseTo(1.101, 10);
  });

  it('three-line break reverses only past three lines', () => {
    const out = lineBreak(closes(10, 11, 12, 13, 10.5, 9.5));
    expect(body(out)).toEqual([[10, 11], [11, 12], [12, 13], [12, 9.5]]);
  });

  it('range bars span exactly the range except the forming bar', () => {
    const bars = rangeBars(fixture.candles as Candle[], 1.5);
    expect(bars.length).toBeGreaterThan(50);
    for (const bar of bars.slice(0, -1)) expect(bar.high - bar.low).toBeCloseTo(1.5, 8);
    expect(bars[bars.length - 1].high - bars[bars.length - 1].low).toBeLessThanOrEqual(1.5 + 1e-8);
    expect(increasing(bars)).toBe(true);
    const total = (list: Candle[]) => list.reduce((a, b) => a + b.volume, 0);
    expect(total(bars)).toBe(total(fixture.candles as Candle[]));
  });

  it('Kagi turns thick above the shoulder and thin below the waist', () => {
    const columns = kagi(closes(10, 12, 11, 14, 9), 1);
    expect(columns.map((k) => [k.open, k.close])).toEqual([[10, 12], [12, 11], [11, 14], [14, 9]]);
    expect(columns[2].segments).toEqual([{ from: 11, to: 14, thick: true }]);
    expect(columns[3].segments).toEqual([{ from: 14, to: 11, thick: true }, { from: 11, to: 9, thick: false }]);
  });

  it('point and figure uses a three-box reversal', () => {
    const columns = pointAndFigure(closes(10, 15, 13, 11.5, 16), 1);
    expect(columns.map((p) => [p.kind, p.low, p.high])).toEqual([['X', 10, 15], ['O', 12, 14], ['X', 13, 16]]);
  });

  it.each(CHART_TYPES.map((t) => t.id))('%s output is ordered, valid and does not mutate input', (type) => {
    const input = structuredClone(fixture.candles) as Candle[];
    const out = transformCandles(type, input, 0);
    expect(out.length).toBeGreaterThan(0);
    expect(increasing(out)).toBe(true);
    for (const b of out) expect(b.high >= Math.max(b.open, b.close) - 1e-9 && b.low <= Math.min(b.open, b.close) + 1e-9).toBe(true);
    expect(input).toEqual(fixture.candles);
    expect(transformCandles(type, [], 0)).toEqual([]);
  });

  it('picks a tidy automatic box size', () => {
    const size = autoBoxSize(fixture.candles as Candle[]);
    expect([1, 2, 5].some((s) => Math.abs(size / 10 ** Math.floor(Math.log10(size)) - s) < 1e-9)).toBe(true);
  });
});
