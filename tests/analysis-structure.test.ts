import { describe, expect, it } from 'vitest';
import { structureFindings, trendAt } from '@/lib/analysis/structure';
import { DEFAULT_SETTINGS, type AnalysisInput } from '@/lib/analysis/types';
import { series } from './fixtures/analysis';

const settings = { ...DEFAULT_SETTINGS, swingStrength: 1 };
const input = (candles: ReturnType<typeof series>): AnalysisInput => ({ candles, timeframeSeconds: 3600, forexDay: false });

/** Rises to a swing high of 13, then closes above it on bar 4. */
const RISE: Array<[number, number, number, number]> = [
  [10, 11, 9, 10], [10, 13, 10, 12], [12, 12, 10, 11], [11, 12.5, 10.5, 12], [12, 14, 12.2, 13.8],
];
/** Then pulls back to a swing low of 12 and closes below it on bar 7. */
const FALL: Array<[number, number, number, number]> = [
  [13.5, 13.6, 12, 12.2], [12.2, 13.8, 12.4, 13.6], [13.6, 13.7, 11, 11.5],
];
/** Fifteen quiet bars so ATR(14) exists before the pattern starts. */
const QUIET: Array<[number, number, number, number]> = Array.from({ length: 15 }, (_, k) => [10 + k * 0.01, 10.5 + k * 0.01, 9.5 + k * 0.01, 10 + k * 0.01]);

describe('structureFindings', () => {
  it('reports a bullish bos when a bar closes above the last swing high', () => {
    const found = structureFindings(input(series(RISE)), settings);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ model: 'structure', kind: 'bos', direction: 'bullish', levels: { broken: 13 }, startTime: 3600, endTime: 4 * 3600 });
    expect(found[0].evidence).toEqual([3600, 4 * 3600]);
  });

  it('does not count a wick above the swing high without a close', () => {
    const wick = [...RISE.slice(0, 4), [12, 14, 12.2, 12.8] as [number, number, number, number]];
    expect(structureFindings(input(series(wick)), settings)).toEqual([]);
  });

  it('reports a bearish choch when an uptrend closes below its last swing low', () => {
    const found = structureFindings(input(series([...RISE, ...FALL])), settings);
    expect(found.map((f) => f.kind)).toEqual(['bos', 'choch']);
    expect(found[1]).toMatchObject({ direction: 'bearish', levels: { broken: 12 } });
    expect(trendAt(input(series([...RISE, ...FALL])), settings)).toBe('bearish');
  });

  it('reports the break as mss when the breaking bar is at least 1.5 x ATR', () => {
    const found = structureFindings(input(series([...QUIET, ...RISE, ...FALL])), settings);
    expect(found[found.length - 1]).toMatchObject({ kind: 'mss', direction: 'bearish' });
    expect(found[found.length - 1].confidenceWhy).toContain('ATR');
  });

  it('gives no findings, and does not throw, when there are no swings', () => {
    expect(structureFindings(input([]), settings)).toEqual([]);
    expect(structureFindings(input(series(Array.from({ length: 20 }, () => [5, 5, 5, 5] as [number, number, number, number]))), settings)).toEqual([]);
    expect(trendAt(input([]), settings)).toBe('neutral');
  });
});
