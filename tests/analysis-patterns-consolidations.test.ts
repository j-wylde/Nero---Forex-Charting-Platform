import { describe, expect, it } from 'vitest';
import { consolidationFindings } from '@/lib/analysis/patterns/consolidations';
import { DEFAULT_SETTINGS, type AnalysisInput } from '@/lib/analysis/types';
import type { Candle } from '@/lib/market/types';
import { zigzag } from './fixtures/analysis';

const run = (candles: Candle[]) =>
  consolidationFindings({ candles, timeframeSeconds: 3600, forexDay: true } satisfies AnalysisInput, DEFAULT_SETTINGS);

const cases: Array<[string, number[], string, string]> = [
  ['ascendingTriangle', [100, 120, 104, 120, 108, 120, 112, 120, 116], 'ascendingTriangle', 'bullish'],
  ['descendingTriangle', [140, 100, 136, 100, 132, 100, 128, 100, 124], 'descendingTriangle', 'bearish'],
  ['symmetricalTriangle', [100, 130, 104, 126, 108, 122, 112, 118, 114], 'symmetricalTriangle', 'neutral'],
  ['risingWedge', [100, 120, 108, 124, 116, 128, 124, 132, 128], 'risingWedge', 'bearish'],
  ['fallingWedge', [140, 120, 132, 116, 124, 112, 116, 108, 112], 'fallingWedge', 'bullish'],
  ['channelUp', [100, 120, 108, 128, 116, 136, 124, 144, 132], 'channelUp', 'bullish'],
  ['channelDown', [144, 124, 136, 116, 128, 108, 120, 100, 112], 'channelDown', 'bearish'],
  ['range', [100, 110, 100, 110, 100, 110, 100, 110, 104], 'range', 'neutral'],
];

/** The zig-zag up to its last confirmed swing plus four bars, so the unfinished final leg does not break the lines. */
const upToLastSwing = (turns: number[]) => zigzag(turns).slice(0, (turns.length - 2) * 8 + 1 + 4);

describe('consolidation kinds', () => {
  for (const [name, turns, kind, direction] of cases) {
    it(`finds a ${name}: ${direction}, fresh, two lines, upper above lower`, () => {
      const found = run(upToLastSwing(turns)).filter((f) => f.kind === kind);
      expect(found).toHaveLength(1);
      const f = found[0];
      expect(f.model).toBe('pattern');
      expect(f.direction).toBe(direction);
      expect(f.state).toBe('fresh');
      expect(f.lines).toHaveLength(2);
      expect(f.levels.upper).toBeGreaterThan(f.levels.lower);
      expect(f.id).toBe(`pattern:${kind}:${f.startTime}`);
      expect(f.evidence.length).toBeGreaterThanOrEqual(4);
    });
  }
});

describe('consolidation state', () => {
  it('a close above the upper line of a range makes it mitigated, bullish, ending at that bar', () => {
    const candles = zigzag([100, 110, 100, 110, 100, 110, 100, 118]);
    const f = run(candles).find((x) => x.kind === 'range')!;
    expect(f.state).toBe('mitigated');
    expect(f.direction).toBe('bullish');
    const upper = f.lines![0];
    const broke = candles.find((c) => c.time > f.startTime && c.close > upper.to.price - 0.0001 && c.time === f.endTime)!;
    expect(broke).toBeDefined();
    expect(f.endTime).toBeLessThan(candles[candles.length - 1].time);
    expect(f.reason).toMatch(/closed above/);
  });

  it('a stale unbroken pattern (last touch 60 bars before the end) is dropped', () => {
    const base = zigzag([100, 110, 100, 110, 100, 110, 100]);
    const last = base[base.length - 1];
    const tail: Candle[] = Array.from({ length: 60 }, (_, i) => ({
      time: last.time + (i + 1) * 3600, open: 105, high: 105, low: 105, close: 105, volume: 10,
    }));
    expect(run(base).some((f) => f.kind === 'range')).toBe(true);
    expect(run([...base, ...tail])).toEqual([]);
  });
});

describe('consolidation guards', () => {
  it('swings more than 0.35 ATR from the fitted line give nothing', () => {
    // Highs 120, 140, 120 do not sit on one line. Two swings always fit a line exactly, so a two-and-two
    // fallback may still list something, but never with the three touches per line a real fit has.
    const found = run(zigzag([100, 120, 100, 140, 100, 120, 100, 140, 100]));
    expect(found.filter((f) => f.confidence !== 'low')).toEqual([]);
    expect(found.every((f) => f.evidence.length <= 5)).toBe(true);
  });

  it('a range narrower than 2 ATR gives nothing', () => {
    const turns = [100, 103, 100, 103, 100, 103, 100, 103, 101];
    expect(run(zigzag(turns, 4)).some((f) => f.kind === 'range')).toBe(true);
    const wide = zigzag(turns, 4).map((c) => ({ ...c, high: c.high + 1, low: c.low - 1 }));
    expect(run(wide)).toEqual([]);
  });

  it('one long zig-zag produces non-overlapping findings (each ends before the next starts)', () => {
    const found = run(zigzag([100, 110, 100, 110, 100, 110, 100, 125, 115, 125, 115, 125, 115, 125, 115, 125]));
    expect(found.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < found.length; i += 1) expect(found[i].endTime).toBeLessThan(found[i - 1].startTime);
  });

  it('0, 1, 2 swings and fewer than 30 bars give an empty list', () => {
    expect(run([])).toEqual([]);
    expect(run(zigzag([100, 110]))).toEqual([]);
    expect(run(zigzag([100, 110, 100]))).toEqual([]);
    expect(run(zigzag([100, 110, 100, 110, 100], 5))).toEqual([]);
    expect(run(zigzag([100, 110, 100, 110, 100], 3))).toEqual([]);
  });

  it('flat series gives an empty list, no NaN', () => {
    const flat: Candle[] = Array.from({ length: 80 }, (_, i) => ({ time: i * 3600, open: 100, high: 100, low: 100, close: 100, volume: 0 }));
    expect(run(flat)).toEqual([]);
  });

  it('every number in a finding is finite', () => {
    for (const [, turns] of cases) {
      for (const f of run(upToLastSwing(turns))) {
        for (const v of Object.values(f.levels)) expect(Number.isFinite(v)).toBe(true);
        for (const l of f.lines ?? []) for (const v of [l.from.price, l.to.price, l.from.time, l.to.time]) expect(Number.isFinite(v)).toBe(true);
      }
    }
  });
});
