/**
 * Returns and seasonal paths worked out from a market's daily bars. Everything
 * comes from bars the broker sent: where the history is too short for a figure,
 * it is left empty rather than estimated.
 */
import type { Candle } from './types';

const DAY = 86_400;

export interface Performance {
  id: '1W' | '1M' | '3M' | '6M' | 'YTD' | '1Y';
  label: string;
  /** Percentage change to the latest price; null when history does not reach back. */
  percent: number | null;
}

const PERIODS: ReadonlyArray<{ id: Performance['id']; label: string; months?: number; days?: number }> = [
  { id: '1W', label: '1 week', days: 7 },
  { id: '1M', label: '1 month', months: 1 },
  { id: '3M', label: '3 months', months: 3 },
  { id: '6M', label: '6 months', months: 6 },
  { id: 'YTD', label: 'Year to date' },
  { id: '1Y', label: '1 year', months: 12 },
];

/** The trading date of a daily bar. Some brokers stamp it with the session's start, the evening before. */
const dateOf = (bar: Candle, shift: number) => new Date((bar.time + shift) * 1000);
const yearStart = (year: number) => Date.UTC(year, 0, 1) / 1000;

/** The same day of an earlier month, held to that month's length. */
function monthsBefore(time: number, months: number): number {
  const d = new Date(time * 1000);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - months);
  const length = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, length));
  return d.getTime() / 1000;
}

/** Close of the last bar dated on or before `time`. */
function closeAt(daily: readonly Candle[], time: number, shift: number): number | null {
  for (let i = daily.length - 1; i >= 0; i -= 1) {
    if (daily[i].time + shift < time) return daily[i].close;
  }
  return null;
}

/** `price` is the latest quote; without one the newest close stands in. */
export function performance(daily: readonly Candle[], price: number | null, shift = 0): Performance[] {
  const newest = daily[daily.length - 1];
  const now = price ?? newest?.close ?? null;
  return PERIODS.map(({ id, label, months, days }) => {
    if (!newest || now === null) return { id, label, percent: null };
    const today = Math.floor((newest.time + shift) / DAY) * DAY;
    // The reference is the close at the end of the day the period began.
    const boundary = id === 'YTD' ? yearStart(dateOf(newest, shift).getUTCFullYear())
      : (days ? today - days * DAY : monthsBefore(today, months!)) + DAY;
    const from = closeAt(daily, boundary, shift);
    return { id, label, percent: from ? ((now - from) / from) * 100 : null };
  });
}

export interface SeasonPoint {
  /** Position in the calendar year, 0 (1 January) to 1. */
  at: number;
  /** Change since the previous year's last close, in percent. */
  percent: number;
}

export interface Season {
  year: number;
  points: SeasonPoint[];
}

/**
 * One path per calendar year, newest first. A year is shown only when its
 * starting level is known: the previous year's last close, or an opening bar in
 * the first week of January.
 */
export function seasons(daily: readonly Candle[], count: number, shift = 0): Season[] {
  const byYear = new Map<number, Candle[]>();
  for (const bar of daily) {
    const year = dateOf(bar, shift).getUTCFullYear();
    const bars = byYear.get(year);
    if (bars) bars.push(bar);
    else byYear.set(year, [bar]);
  }
  const out: Season[] = [];
  for (const [year, bars] of [...byYear].sort((a, b) => b[0] - a[0])) {
    if (out.length >= count) break;
    const start = yearStart(year);
    const length = yearStart(year + 1) - start;
    const previous = byYear.get(year - 1);
    const base = previous ? previous[previous.length - 1].close
      : bars[0].time + shift - start < 7 * DAY ? bars[0].open : null;
    if (!base) continue;
    out.push({
      year,
      points: bars.map((bar) => ({
        at: Math.min(1, Math.max(0, (Math.floor((bar.time + shift - start) / DAY) * DAY) / (length - DAY))),
        percent: ((bar.close - base) / base) * 100,
      })),
    });
  }
  return out;
}

export interface MonthlyReturns {
  year: number;
  /** January to December; null where there is no data or no starting close. */
  months: Array<number | null>;
}

/** Month-by-month change, close to close, newest year first. */
export function monthlyReturns(daily: readonly Candle[], count: number, shift = 0): MonthlyReturns[] {
  const closes = new Map<number, number>();
  for (const bar of daily) {
    const date = dateOf(bar, shift);
    closes.set(date.getUTCFullYear() * 12 + date.getUTCMonth(), bar.close);
  }
  const years = [...new Set([...closes.keys()].map((k) => Math.floor(k / 12)))].sort((a, b) => b - a);
  return years
    .map((year) => ({
      year,
      months: Array.from({ length: 12 }, (_, month) => {
        const close = closes.get(year * 12 + month);
        const before = closes.get(year * 12 + month - 1);
        return close === undefined || !before ? null : ((close - before) / before) * 100;
      }),
    }))
    .filter((row) => row.months.some((m) => m !== null))
    .slice(0, count);
}

export interface PriceRange {
  low: number;
  high: number;
}

/** Highest and lowest price of the last 52 weeks; null with less than a year of history. */
export function yearRange(daily: readonly Candle[]): PriceRange | null {
  const newest = daily[daily.length - 1];
  if (!newest) return null;
  const since = newest.time - 364 * DAY;
  // A few days of slack, as the oldest day may fall on a weekend.
  if (daily[0].time > since + 5 * DAY) return null;
  let low = Infinity;
  let high = -Infinity;
  for (const bar of daily) {
    if (bar.time < since) continue;
    low = Math.min(low, bar.low);
    high = Math.max(high, bar.high);
  }
  return { low, high };
}
