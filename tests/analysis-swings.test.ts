import { describe, expect, it } from 'vitest';
import { atr, swingPoints } from '@/lib/analysis/swings';
import { fromHighs, series } from './fixtures/analysis';

describe('swingPoints', () => {
  it('finds a high only after strength bars on both sides', () => {
    const highs = swingPoints(fromHighs([1, 2, 5, 3, 2, 1, 1]), 2).filter((s) => s.type === 'high');
    expect(highs).toHaveLength(1);
    expect(highs[0]).toMatchObject({ index: 2, price: 5, time: 2 * 3600 });
  });

  it('does not report a swing until strength bars have closed after it', () => {
    const highs = swingPoints(fromHighs([1, 2, 5, 3]), 2).filter((s) => s.type === 'high');
    expect(highs).toHaveLength(0);
  });

  it('does not count equal neighbouring highs as swings', () => {
    const highs = swingPoints(fromHighs([1, 2, 5, 5, 2, 1, 1]), 2).filter((s) => s.type === 'high');
    expect(highs).toHaveLength(0);
  });

  it('finds a swing low the same way', () => {
    const lows = swingPoints(series([[5, 6, 5, 5.5], [4, 5, 4, 4.5], [1, 2, 0, 1], [4, 5, 3, 4], [5, 6, 4, 5], [6, 7, 5, 6]]), 2).filter((s) => s.type === 'low');
    expect(lows).toHaveLength(1);
    expect(lows[0]).toMatchObject({ index: 2, price: 0 });
  });

  it('returns nothing for fewer bars than a swing needs', () => {
    expect(swingPoints([], 3)).toEqual([]);
    expect(swingPoints(fromHighs([1, 2]), 3)).toEqual([]);
  });
});

describe('atr', () => {
  it('is NaN before the period is complete and positive after', () => {
    const values = atr(fromHighs(Array.from({ length: 20 }, (_, i) => 10 + (i % 3))), 14);
    expect(values).toHaveLength(20);
    expect(Number.isNaN(values[12])).toBe(true);
    expect(values[13]).toBeGreaterThan(0);
    expect(values[19]).toBeGreaterThan(0);
  });

  it('is 0, not NaN, for zero-range bars once the period is reached', () => {
    const flat = series(Array.from({ length: 20 }, () => [5, 5, 5, 5] as [number, number, number, number]));
    const values = atr(flat, 14);
    expect(values[13]).toBe(0);
    expect(values[19]).toBe(0);
  });
});
