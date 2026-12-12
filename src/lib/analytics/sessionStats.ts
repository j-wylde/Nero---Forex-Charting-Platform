import { isClosed, tradeProfit, type JournalEntry } from '@/lib/journal';

/* ------------------------------------------------------------------ constants */

export type SessionKey = 'ldn' | 'ny' | 'other';
export const SESSION_KEYS: SessionKey[] = ['ldn', 'ny', 'other'];
export const SESSION_LABELS: Record<SessionKey, string> = { ldn: 'Ldn', ny: 'Ny', other: 'Other' };
/**
 * UTC hour windows [from, to) a trade is opened in. London 07:00-12:00, New York 12:00-17:00;
 * every other hour (Asia, the late New York afternoon, the rollover) counts as "other".
 * They are UTC on purpose: the session of a trade must not depend on the viewer's time zone.
 */
export const SESSION_HOURS_UTC: Record<'ldn' | 'ny', readonly [number, number]> = { ldn: [7, 12], ny: [12, 17] };

export const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const;

export function sessionOf(openedAt: number): SessionKey {
  const hour = new Date(openedAt * 1000).getUTCHours();
  for (const key of ['ldn', 'ny'] as const) {
    const [from, to] = SESSION_HOURS_UTC[key];
    if (hour >= from && hour < to) return key;
  }
  return 'other';
}

/* ------------------------------------------------------------------ formatting */

export function formatMoney(v: number): string {
  const text = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${v < 0 && Number(Math.abs(v).toFixed(2)) !== 0 ? '-' : ''}$${text}`;
}

export const formatPercent = (v: number): string => `${(Object.is(v, -0) || Math.abs(v) < 0.005 ? 0 : v).toFixed(2)}%`;

/** "45s", "37m", "1h 22m", "2d 3h". */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

/* ------------------------------------------------------------------ time zones */

export interface ZonedParts { year: number; month: number; day: number; hour: number; minute: number; weekday: number }

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    const options: Intl.DateTimeFormatOptions = { hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' };
    try {
      f = new Intl.DateTimeFormat('en-US', { ...options, timeZone });
    } catch {
      f = new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' });
    }
    formatters.set(timeZone, f);
  }
  return f;
}

/** Calendar fields of a UTC-seconds timestamp in an IANA time zone (falls back to UTC for an unknown one). */
export function zonedParts(seconds: number, timeZone: string): ZonedParts {
  const p: Record<string, number> = {};
  for (const part of formatterFor(timeZone).formatToParts(new Date(seconds * 1000))) {
    if (part.type !== 'literal') p[part.type] = Number(part.value);
  }
  const weekday = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
  return { year: p.year, month: p.month, day: p.day, hour: p.hour % 24, minute: p.minute, weekday };
}

const pad = (n: number) => String(n).padStart(2, '0');
export const dayKey = (year: number, month: number, day: number) => `${year}-${pad(month)}-${pad(day)}`;

/* ------------------------------------------------------------------ small maths */

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
const mean = (list: number[]): number | null => (list.length ? sum(list) / list.length : null);

/** Linear-interpolated quantile (q in 0..1) of an ascending list; null when empty. */
export function quantile(sorted: number[], q: number): number | null {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * Math.min(1, Math.max(0, q));
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export interface BoxStats { count: number; min: number; q1: number; median: number; q3: number; max: number; mean: number }

export function boxStats(values: number[]): BoxStats | null {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  return {
    count: sorted.length, min: sorted[0], q1: quantile(sorted, 0.25)!, median: quantile(sorted, 0.5)!,
    q3: quantile(sorted, 0.75)!, max: sorted[sorted.length - 1], mean: sum(sorted) / sorted.length,
  };
}

/** Length of every run of consecutive trades with the given sign (profit > 0 for 1, < 0 for -1); a flat trade ends a run. */
export function streakLengths(profits: number[], sign: 1 | -1): number[] {
  const runs: number[] = [];
  let run = 0;
  for (const p of profits) {
    if (Math.sign(p) === sign) run += 1;
    else if (run) { runs.push(run); run = 0; }
  }
  if (run) runs.push(run);
  return runs;
}

/** Round axis ticks covering [min, max]. */
export function niceTicks(min: number, max: number, target = 5): { ticks: number[]; min: number; max: number } {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { ticks: [0, 1], min: 0, max: 1 };
  if (min === max) { const pad2 = Math.abs(min) || 1; min -= pad2; max += pad2; }
  const raw = (max - min) / Math.max(1, target);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.abs(v) < step / 1e6 ? 0 : Number(v.toPrecision(12)));
  return { ticks, min: lo, max: hi };
}

/* ------------------------------------------------------------------ trade rows */

export interface TradeRow {
  id: string;
  side: 'long' | 'short';
  session: SessionKey;
  openedAt: number;
  closedAt: number;
  /** Seconds open; null when the close time was not recorded. */
  durationSec: number | null;
  profit: number;
  /** Profit as a percentage of the balance just before the trade (capital + profit of trades closed earlier). */
  percent: number;
  balanceBefore: number;
  /** Weekday (0 = Sunday) and minute of day of the open time in the chosen time zone. */
  openWeekday: number;
  openMinute: number;
  closeKey: string;
  /** Adverse / favourable excursion in percent of the entry price; null when peak/trough are unknown. */
  mae: number | null;
  mfe: number | null;
  /** Favourable excursion in multiples of the initial risk; null without a stop or an excursion. */
  mfeR: number | null;
  /** |target - entry| / |entry - stop|; null unless both are set. */
  plannedRr: number | null;
}

function excursions(e: JournalEntry): { mae: number | null; mfe: number | null; mfeR: number | null } {
  const { peak, trough, entry } = e;
  if (peak == null || trough == null || !(entry > 0)) return { mae: null, mfe: null, mfeR: null };
  const long = e.side === 'long';
  const adverse = Math.max(0, long ? entry - trough : peak - entry);
  const favourable = Math.max(0, long ? peak - entry : entry - trough);
  const risk = e.stop != null && e.stop !== entry ? Math.abs(entry - e.stop) : 0;
  return { mae: (adverse / entry) * 100, mfe: (favourable / entry) * 100, mfeR: risk ? favourable / risk : null };
}

/* ------------------------------------------------------------------ results */

export interface GroupStats {
  count: number;
  avgDuration: number | null;
  avgStreak: number;
  maxStreak: number;
  avgPercent: number | null;
  /** Best win (max percent) for winners, worst loss (min percent) for losers. */
  extremePercent: number | null;
}

export interface SessionStat { profit: number; trades: number; wins: number; winRate: number | null; avgMfeR: number | null }
export interface TimeBucket { start: number; label: string; profit: number; trades: number }
export interface WeekdayStat { day: number; label: string; net: number; grossProfit: number; grossLoss: number; trades: number }
export interface DayStat { key: string; year: number; month: number; day: number; profit: number; trades: number; balanceStart: number; percent: number }
export interface PeriodCell { profit: number; trades: number; percent: number }
export interface YearRow { year: number; months: Array<PeriodCell | null>; ytd: PeriodCell | null }
export interface CurvePoint { n: number; t: number; value: number; id: string }

export interface TradeAnalytics {
  empty: boolean;
  capital: number;
  timeZone: string;
  trades: TradeRow[];
  curve: CurvePoint[];
  overview: { total: number; taken: number; missed: number; avgPlannedRr: number | null; avgDuration: number | null; winRate: number | null; avgProfit: number | null; netProfit: number };
  winners: GroupStats;
  losers: GroupStats;
  sessions: Record<SessionKey, SessionStat>;
  drawdown: BoxStats | null;
  potentialProfit: BoxStats | null;
  profitableRr: BoxStats | null;
  weekdays: WeekdayStat[];
  daily: DayStat[];
  years: YearRow[];
  /** Month of the latest trade, where the calendar starts. */
  latestMonth: { year: number; month: number } | null;
}

export interface AnalyzeInput { entries: JournalEntry[]; capital: number; missed?: number; timeZone?: string }

function groupStats(rows: TradeRow[], sign: 1 | -1): GroupStats {
  const group = rows.filter((r) => Math.sign(r.profit) === sign);
  const runs = streakLengths(rows.map((r) => r.profit), sign);
  const percents = group.map((r) => r.percent);
  return {
    count: group.length,
    avgDuration: mean(group.flatMap((r) => (r.durationSec === null ? [] : [r.durationSec]))),
    avgStreak: runs.length ? sum(runs) / runs.length : 0,
    maxStreak: runs.length ? Math.max(...runs) : 0,
    avgPercent: mean(percents),
    extremePercent: percents.length ? (sign === 1 ? Math.max(...percents) : Math.min(...percents)) : null,
  };
}

function buildDaily(rows: TradeRow[], capital: number): DayStat[] {
  const days: DayStat[] = [];
  let balance = capital;
  for (const r of rows) {
    let d = days[days.length - 1];
    if (!d || d.key !== r.closeKey) {
      const [year, month, day] = r.closeKey.split('-').map(Number);
      d = { key: r.closeKey, year, month, day, profit: 0, trades: 0, balanceStart: balance, percent: 0 };
      days.push(d);
    }
    d.profit += r.profit;
    d.trades += 1;
    balance += r.profit;
  }
  for (const d of days) d.percent = d.balanceStart > 0 ? (d.profit / d.balanceStart) * 100 : 0;
  return days;
}

function buildYears(daily: DayStat[]): YearRow[] {
  if (!daily.length) return [];
  const cell = (list: DayStat[]): PeriodCell | null =>
    list.length ? { profit: sum(list.map((d) => d.profit)), trades: sum(list.map((d) => d.trades)), percent: list[0].balanceStart > 0 ? (sum(list.map((d) => d.profit)) / list[0].balanceStart) * 100 : 0 } : null;
  const rows: YearRow[] = [];
  for (let year = daily[0].year; year <= daily[daily.length - 1].year; year += 1) {
    const ofYear = daily.filter((d) => d.year === year);
    rows.push({ year, months: MONTH_LABELS.map((_, i) => cell(ofYear.filter((d) => d.month === i + 1))), ytd: cell(ofYear) });
  }
  return rows;
}

export function analyzeTrades({ entries, capital, missed = 0, timeZone = 'UTC' }: AnalyzeInput): TradeAnalytics {
  const closed = entries
    .filter(isClosed)
    .map((e, index) => ({ e, index, profit: tradeProfit(e) ?? 0, closedAt: e.closedAt ?? e.openedAt }))
    .sort((a, b) => a.closedAt - b.closedAt || a.e.openedAt - b.e.openedAt || a.index - b.index);

  let balance = capital;
  const trades: TradeRow[] = closed.map(({ e, profit, closedAt }) => {
    const open = zonedParts(e.openedAt, timeZone);
    const close = zonedParts(closedAt, timeZone);
    const row: TradeRow = {
      id: e.id, side: e.side, session: sessionOf(e.openedAt), openedAt: e.openedAt, closedAt,
      durationSec: e.closedAt === null ? null : Math.max(0, e.closedAt - e.openedAt),
      profit, balanceBefore: balance, percent: balance > 0 ? (profit / balance) * 100 : 0,
      openWeekday: open.weekday, openMinute: open.hour * 60 + open.minute, closeKey: dayKey(close.year, close.month, close.day),
      ...excursions(e),
      plannedRr: e.stop != null && e.target != null && e.stop !== e.entry ? Math.abs(e.target - e.entry) / Math.abs(e.entry - e.stop) : null,
    };
    balance += profit;
    return row;
  });

  const sessions = Object.fromEntries(SESSION_KEYS.map((key) => {
    const group = trades.filter((t) => t.session === key);
    const wins = group.filter((t) => t.profit > 0).length;
    const rs = group.flatMap((t) => (t.mfeR === null ? [] : [t.mfeR]));
    return [key, { profit: sum(group.map((t) => t.profit)), trades: group.length, wins, winRate: group.length ? (wins / group.length) * 100 : null, avgMfeR: mean(rs) }];
  })) as Record<SessionKey, SessionStat>;

  const weekdays: WeekdayStat[] = WEEKDAY_LABELS.map((label, day) => {
    const group = trades.filter((t) => t.openWeekday === day);
    return {
      day, label, net: sum(group.map((t) => t.profit)), trades: group.length,
      grossProfit: sum(group.filter((t) => t.profit > 0).map((t) => t.profit)),
      grossLoss: sum(group.filter((t) => t.profit < 0).map((t) => t.profit)),
    };
  });

  const daily = buildDaily(trades, capital);
  const last = daily[daily.length - 1];
  const wins = trades.filter((t) => t.profit > 0).length;
  const known = <K extends 'mae' | 'mfe' | 'mfeR'>(k: K) => trades.flatMap((t) => (t[k] === null ? [] : [t[k] as number]));
  let running = 0;

  return {
    empty: trades.length === 0, capital, timeZone, trades,
    curve: trades.map((t, i) => ({ n: i + 1, t: t.closedAt, value: (running += t.profit), id: t.id })),
    overview: {
      total: trades.length, taken: trades.length, missed: Math.max(0, Math.floor(missed)),
      avgPlannedRr: mean(trades.flatMap((t) => (t.plannedRr === null ? [] : [t.plannedRr]))),
      avgDuration: mean(trades.flatMap((t) => (t.durationSec === null ? [] : [t.durationSec]))),
      winRate: trades.length ? (wins / trades.length) * 100 : null,
      avgProfit: mean(trades.map((t) => t.profit)), netProfit: sum(trades.map((t) => t.profit)),
    },
    winners: groupStats(trades, 1), losers: groupStats(trades, -1), sessions,
    drawdown: boxStats(known('mae')), potentialProfit: boxStats(known('mfe')), profitableRr: boxStats(known('mfeR')),
    weekdays, daily, years: buildYears(daily),
    latestMonth: last ? { year: last.year, month: last.month } : null,
  };
}

/* ------------------------------------------------------------------ views */

/** Profit by open time of day in buckets of 30 or 60 minutes (all buckets of the day, empty ones included). */
export function pnlByTimeOfDay(trades: TradeRow[], stepMinutes: 30 | 60): TimeBucket[] {
  const buckets: TimeBucket[] = [];
  for (let start = 0; start < 1440; start += stepMinutes) {
    buckets.push({ start, label: `${pad(Math.floor(start / 60))}:${pad(start % 60)}`, profit: 0, trades: 0 });
  }
  for (const t of trades) {
    const b = buckets[Math.floor(t.openMinute / stepMinutes)];
    b.profit += t.profit;
    b.trades += 1;
  }
  return buckets;
}

export interface CalendarCell { key: string; day: number; inMonth: boolean; stat: DayStat | null }

/** Sunday-first weeks covering a month (month 1-12), padded with the neighbouring months' days. */
export function calendarMonth(daily: DayStat[], year: number, month: number): CalendarCell[][] {
  const byKey = new Map(daily.map((d) => [d.key, d]));
  const lead = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const length = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const weeks: CalendarCell[][] = [];
  for (let w = 0; w < Math.ceil((lead + length) / 7); w += 1) {
    weeks.push(Array.from({ length: 7 }, (_, i) => {
      const d = new Date(Date.UTC(year, month - 1, 1 - lead + w * 7 + i));
      const key = dayKey(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
      return { key, day: d.getUTCDate(), inMonth: d.getUTCMonth() === month - 1, stat: byKey.get(key) ?? null };
    }));
  }
  return weeks;
}

/** P&L and trade count of each calendar week, counting only the days of the month itself, and the month total. */
export function weeklyBreakdown(weeks: CalendarCell[][]): { weeks: Array<{ label: string; profit: number; trades: number }>; total: { profit: number; trades: number } } {
  const rows = weeks.map((week, i) => {
    const stats = week.flatMap((c) => (c.inMonth && c.stat ? [c.stat] : []));
    return { label: `Week ${i + 1}`, profit: sum(stats.map((s) => s.profit)), trades: sum(stats.map((s) => s.trades)) };
  });
  return { weeks: rows, total: { profit: sum(rows.map((r) => r.profit)), trades: sum(rows.map((r) => r.trades)) } };
}

export const shiftMonth = (m: { year: number; month: number }, by: number) => {
  const index = m.year * 12 + (m.month - 1) + by;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
};
