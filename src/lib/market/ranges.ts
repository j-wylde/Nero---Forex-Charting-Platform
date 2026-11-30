import { periodKey } from '@/lib/indicators/priceAction';
import type { Candle } from './types';

export type RangeId = '1D' | '5D' | '1M' | '3M' | '6M' | 'YTD' | '1Y' | '5Y' | 'All';

/** The quick ranges under the chart, each with the interval it is read at. */
export const RANGES: ReadonlyArray<{ id: RangeId; label: string; timeframe: string }> = [
  { id: '1D', label: '1 day', timeframe: '1m' },
  { id: '5D', label: '5 days', timeframe: '5m' },
  { id: '1M', label: '1 month', timeframe: '30m' },
  { id: '3M', label: '3 months', timeframe: '1h' },
  { id: '6M', label: '6 months', timeframe: '2h' },
  { id: 'YTD', label: 'Year to date', timeframe: '1D' },
  { id: '1Y', label: '1 year', timeframe: '1D' },
  { id: '5Y', label: '5 years', timeframe: '1W' },
  { id: 'All', label: 'All history', timeframe: '1M' },
];

export interface RangeStart {
  /** Where the view should begin; null means the oldest bar. */
  from: number | null;
  /** False while older bars would still be needed to show the whole range. */
  covered: boolean;
}

const MONTHS: Partial<Record<RangeId, number>> = { '1M': 1, '3M': 3, '6M': 6, '1Y': 12, '5Y': 60 };

/** Counts a range back from the newest loaded bar, so closed markets still show a full range. */
export function rangeStart(id: RangeId, bars: readonly Candle[], forexDay: boolean): RangeStart {
  const newest = bars[bars.length - 1];
  if (!newest || id === 'All') return { from: null, covered: false };

  if (id === '1D' || id === '5D') {
    // Trading days, not calendar days: a weekend does not use up the range.
    let wanted = id === '1D' ? 1 : 5;
    let key = Number.NaN;
    for (let i = bars.length - 1; i >= 0; i -= 1) {
      const next = periodKey(bars[i].time, 'day', forexDay);
      if (next === key) continue;
      if (wanted === 0) return { from: bars[i + 1].time, covered: true };
      key = next;
      wanted -= 1;
    }
    return { from: null, covered: false };
  }

  const end = new Date(newest.time * 1000);
  let from: number;
  if (id === 'YTD') from = Date.UTC(end.getUTCFullYear(), 0, 1) / 1000;
  else {
    const start = new Date(end);
    start.setUTCMonth(start.getUTCMonth() - MONTHS[id]!);
    from = start.getTime() / 1000;
  }
  return { from, covered: bars[0].time <= from };
}
