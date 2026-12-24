import { describe, expect, it } from 'vitest';
import { reversalFindings } from '@/lib/analysis/patterns/reversals';
import { DEFAULT_SETTINGS, type AnalysisInput } from '@/lib/analysis/types';
import { series, zigzag } from './fixtures/analysis';

const run = (candles: ReturnType<typeof zigzag>) =>
  reversalFindings({ candles, timeframeSeconds: 3600, forexDay: true } satisfies AnalysisInput, DEFAULT_SETTINGS);
const kinds = (candles: ReturnType<typeof zigzag>) => run(candles).map((f) => f.kind);
const find = (candles: ReturnType<typeof zigzag>, kind: string) => run(candles).find((f) => f.kind === kind)!;

describe('double top and bottom', () => {
  const top = zigzag([90, 120, 108, 120, 112]);
  it('finds a double top with its neckline, unbroken => fresh, bearish', () => {
    const [f, ...rest] = run(top);
    expect(rest).toEqual([]);
    expect(f.kind).toBe('doubleTop');
    expect(f.direction).toBe('bearish');
    expect(f.state).toBe('fresh');
    expect(f.model).toBe('pattern');
    expect(f.levels.top).toBeCloseTo(120.3, 6);
    expect(f.levels.neckline).toBeCloseTo(107.7, 6);
    expect(f.evidence).toHaveLength(3); // both highs and the valley
    expect(f.lines).toHaveLength(1);
    expect(f.id).toBe(`pattern:doubleTop:${f.startTime}`);
    expect(f.endTime).toBe(top[top.length - 1].time);
  });
  it('a close below the neckline makes it mitigated with the breakout bar as end time and confidence high', () => {
    const broken = zigzag([90, 120, 108, 120, 104]);
    const [f] = run(broken);
    expect(f.state).toBe('mitigated');
    expect(f.confidence).toBe('high');
    const breakout = broken.find((c, i) => i > 24 && c.close < 107.7)!;
    expect(f.endTime).toBe(breakout.time);
    expect(f.evidence).toContain(breakout.time);
    expect(f.reason).toMatch(/confirmed/);
  });
  it('a close above the top by more than half an ATR before any breakout makes it invalidated', () => {
    const f = find(zigzag([90, 120, 108, 120, 114, 128]), 'doubleTop');
    expect(f.state).toBe('invalidated');
  });
  it('a double bottom is the bullish mirror', () => {
    const [f] = run(zigzag([130, 100, 112, 100, 108]));
    expect(f.kind).toBe('doubleBottom');
    expect(f.direction).toBe('bullish');
    expect(f.state).toBe('fresh');
    expect(f.levels.bottom).toBeCloseTo(99.7, 6);
    expect(f.levels.neckline).toBeCloseTo(112.3, 6);
    expect(run(zigzag([130, 100, 112, 100, 116]))[0].state).toBe('mitigated');
  });
  it('highs further apart than 0.5 ATR give nothing', () => {
    expect(kinds(zigzag([90, 120, 108, 127, 112]))).not.toContain('doubleTop');
  });
  it('valleys shallower than 1.5 ATR give nothing', () => {
    expect(kinds(zigzag([90, 120, 119, 120, 112]))).toEqual([]);
  });
});

describe('triple top and bottom', () => {
  it('three equal highs give one tripleTop and no doubleTop for the same pairs', () => {
    const found = run(zigzag([90, 120, 108, 120, 108, 120, 112]));
    // The two equal lows between the highs are a double bottom in their own right; only the tops are compared here.
    const tops = found.filter((f) => /Top$/.test(f.kind));
    expect(tops.map((f) => f.kind)).toEqual(['tripleTop']);
    expect(tops[0].direction).toBe('bearish');
    expect(tops[0].evidence.length).toBeGreaterThanOrEqual(5);
  });
  it('three equal lows give a tripleBottom', () => {
    expect(run(zigzag([130, 100, 112, 100, 112, 100, 108])).filter((f) => /Bottom$/.test(f.kind)).map((f) => f.kind)).toEqual(['tripleBottom']);
  });
});

describe('head and shoulders', () => {
  const hs = zigzag([90, 110, 100, 120, 100, 110, 104]);
  it('finds a head and shoulders; the neckline is a line with two anchors', () => {
    const f = find(hs, 'headShoulders');
    expect(f.direction).toBe('bearish');
    expect(f.state).toBe('fresh');
    expect(f.lines).toHaveLength(1);
    expect(f.lines![0].from.time).toBeLessThan(f.lines![0].to.time);
    expect(f.levels.head).toBeCloseTo(120.3, 6);
    expect(f.levels.neckline).toBeCloseTo(99.7, 6);
  });
  it('a close below the neckline confirms it', () => {
    const f = find(zigzag([90, 110, 100, 120, 100, 110, 94]), 'headShoulders');
    expect(f.state).toBe('mitigated');
    expect(f.confidence).toBe('high');
  });
  it('finds an inverse head and shoulders', () => {
    const f = find(zigzag([130, 110, 120, 100, 120, 110, 116]), 'inverseHeadShoulders');
    expect(f.direction).toBe('bullish');
  });
  it('a shoulder higher than the head gives nothing', () => {
    expect(kinds(zigzag([90, 120, 100, 110, 100, 120, 104]))).not.toContain('headShoulders');
  });
});

describe('edges', () => {
  it('0, 1 and 2 swings and fewer than 30 bars return an empty list without throwing', () => {
    expect(run([])).toEqual([]);
    expect(run(zigzag([90, 120]))).toEqual([]);
    expect(run(zigzag([90, 120, 100], 20))).toEqual([]);
    expect(run(zigzag([90, 120, 100, 125], 10))).toEqual([]);
  });
  it('a flat series returns an empty list with no NaN anywhere', () => {
    const flat = series(Array.from({ length: 80 }, () => [100, 100, 100, 100] as [number, number, number, number]));
    expect(run(flat)).toEqual([]);
  });
  it('findings are newest first', () => {
    const found = run(zigzag([90, 120, 108, 120, 100, 80, 100, 80, 92]));
    expect(found.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < found.length; i += 1) expect(found[i - 1].startTime).toBeGreaterThanOrEqual(found[i].startTime);
  });
  it('every number in every finding is finite', () => {
    for (const turns of [[90, 120, 108, 120, 104], [90, 110, 100, 120, 100, 110, 94], [130, 100, 112, 100, 108]]) {
      for (const f of run(zigzag(turns))) {
        const numbers = [f.startTime, f.endTime, ...f.evidence, ...Object.values(f.levels), ...(f.lines ?? []).flatMap((l) => [l.from.time, l.from.price, l.to.time, l.to.price])];
        expect(numbers.every(Number.isFinite)).toBe(true);
      }
    }
  });
});
