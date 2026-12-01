import { describe, expect, it } from 'vitest';
import { monthlyReturns, performance, seasons, yearRange } from '@/lib/market/performance';
import type { Candle } from '@/lib/market/types';

const at = (date: string) => Date.parse(`${date}T00:00:00Z`) / 1000;
const bar = (date: string, close: number, open = close): Candle =>
  ({ time: at(date), open, high: Math.max(open, close) + 1, low: Math.min(open, close) - 1, close, volume: 1 });

/** One bar a day, closing at 100, 101, 102 … */
const daily = (from: string, to: string) => {
  const out: Candle[] = [];
  for (let t = at(from), i = 0; t <= at(to); t += 86_400, i += 1) out.push({ time: t, open: 100 + i, high: 101 + i, low: 99 + i, close: 100 + i, volume: 1 });
  return out;
};

describe('performance', () => {
  const bars = [
    bar('2025-11-28', 80), bar('2025-12-31', 90), bar('2026-06-01', 100), bar('2026-09-01', 110),
    bar('2026-11-01', 120), bar('2026-11-24', 130), bar('2026-12-01', 143),
  ];
  const of = (id: string, price: number | null = null) => performance(bars, price).find((p) => p.id === id)!.percent;
  it('measures from the close at the start of each period', () => {
    expect(of('1W')).toBeCloseTo(10);
    expect(of('1M')).toBeCloseTo((143 / 120 - 1) * 100);
    expect(of('3M')).toBeCloseTo(30);
    expect(of('6M')).toBeCloseTo(43);
    expect(of('YTD')).toBeCloseTo((143 / 90 - 1) * 100);
    expect(of('1Y')).toBeCloseTo((143 / 80 - 1) * 100);
  });
  it('uses the latest quote when there is one', () => {
    expect(of('1W', 117)).toBeCloseTo(-10);
  });
  it('leaves a period empty when the history is too short', () => {
    expect(performance(bars.slice(-2), null).map((p) => p.percent === null)).toEqual([false, true, true, true, true, true]);
    expect(performance([], null).every((p) => p.percent === null)).toBe(true);
  });
});

describe('seasons', () => {
  it('starts each year from the previous close, newest first', () => {
    const result = seasons(daily('2024-01-01', '2026-03-01'), 3);
    expect(result.map((s) => s.year)).toEqual([2026, 2025, 2024]);
    // 2025's first close is one step above 2024's last.
    const lastOf2024 = 100 + 365;
    expect(result[1].points[0].percent).toBeCloseTo((1 / lastOf2024) * 100);
    expect(result[1].points[0].at).toBe(0);
    expect(result[1].points.at(-1)!.at).toBe(1);
    expect(result[0].points.at(-1)!.at).toBeLessThan(0.2);
  });
  it('omits a year whose start is unknown', () => {
    expect(seasons(daily('2025-06-01', '2026-02-01'), 3).map((s) => s.year)).toEqual([2026]);
  });
  it('dates a bar stamped the evening before by its trading day', () => {
    const evening = [{ ...bar('2025-12-30', 10), time: at('2025-12-30') + 79_200 }, { ...bar('2025-12-31', 11), time: at('2025-12-31') + 79_200 }];
    expect(seasons(evening, 2, 7200)[0]).toMatchObject({ year: 2026, points: [{ at: 0, percent: 10 }] });
  });
});

describe('monthly returns and the yearly range', () => {
  it('compares month closes and leaves gaps empty', () => {
    const rows = monthlyReturns([bar('2025-12-31', 100), bar('2026-01-31', 110), bar('2026-03-15', 99)], 3);
    expect(rows[0].year).toBe(2026);
    expect(rows[0].months[0]).toBeCloseTo(10);
    expect(rows[0].months.slice(1, 4)).toEqual([null, null, null]);
    expect(rows).toHaveLength(1);
  });
  it('needs a year of history for the 52-week range', () => {
    expect(yearRange(daily('2026-01-01', '2026-06-01'))).toBeNull();
    const bars = daily('2025-01-01', '2026-06-01');
    expect(yearRange(bars)).toEqual({ low: bars.at(-365)!.low, high: bars.at(-1)!.high });
  });
});
