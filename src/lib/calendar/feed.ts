import type { Category } from '@/lib/market/types';

export type Impact = 'high' | 'medium' | 'low' | 'holiday';

export interface CalendarEvent {
  id: string;
  /** Milliseconds, UTC. */
  time: number;
  /** Currency the event moves, such as USD; "All" for world events. */
  currency: string;
  title: string;
  impact: Impact;
  forecast: string;
  previous: string;
  /** Published result. Only events imported from saved pages have one; the weekly feed has none. */
  actual?: string;
}

export interface CalendarResponse {
  events: CalendarEvent[];
  /** When the server last read the feed. */
  fetchedAt: number;
  /** The feed could not be refreshed, so these are the last events read. */
  stale: boolean;
  /** Only in a date-range request: whether events were saved for every day of the range. */
  covered?: boolean;
}

const DAY_MS = 86_400_000;
/** UTC day key of a time in milliseconds, e.g. "2026-03-02". */
export const dayKey = (time: number) => new Date(time).toISOString().slice(0, 10);

/** Every UTC day from the first to the last event of a download: the days the feed spoke for. */
export function coveredDays(events: CalendarEvent[]): string[] {
  if (!events.length) return [];
  const days: string[] = [];
  for (let t = Math.floor(events[0].time / DAY_MS) * DAY_MS; t <= events[events.length - 1].time; t += DAY_MS) days.push(dayKey(t));
  return days;
}

export const CALENDAR_SOURCE = { name: 'Forex Factory', url: 'https://www.forexfactory.com/calendar' };
export const CALENDAR_CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD', 'CNY'];
export const IMPACTS: Impact[] = ['high', 'medium', 'low', 'holiday'];
export const IMPACT_LABELS: Record<Impact, string> = {
  high: 'High impact', medium: 'Medium impact', low: 'Low impact', holiday: 'Holiday',
};

const text = (value: unknown, max = 80) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

/** Reads the weekly export, skipping any row that is not a complete event. */
export function parseCalendarFeed(raw: unknown): CalendarEvent[] {
  if (!Array.isArray(raw)) return [];
  const events = raw.flatMap((row: Record<string, unknown> | null) => {
    const title = text(row?.title, 160);
    const time = Date.parse(text(row?.date));
    const currency = text(row?.country, 8);
    const impact = text(row?.impact).toLowerCase() as Impact;
    if (!title || !currency || !Number.isFinite(time)) return [];
    return [{
      id: `${time}|${currency}|${title}`,
      time,
      currency,
      title,
      // Rows without a market rating are shown with the quietest marker.
      impact: IMPACTS.includes(impact) ? impact : 'holiday',
      forecast: text(row?.forecast, 24),
      previous: text(row?.previous, 24),
    } satisfies CalendarEvent];
  });
  const unique = new Map(events.map((e) => [e.id, e]));
  return [...unique.values()].sort((a, b) => a.time - b.time);
}

const INDEX_CURRENCIES: Array<[RegExp, string]> = [
  [/^(DE|GER|FR|EU|ES|SP35|NL|IT)/, 'EUR'],
  [/^UK/, 'GBP'],
  [/^(J|JP|JPN)\d/, 'JPY'],
  [/^AU/, 'AUD'],
  [/^(SW|SMI)/, 'CHF'],
  [/^(HK|CN|CHINA)/, 'CNY'],
];

/** The calendar currencies that matter to a market. */
export function currenciesFor(market: { ticker: string; category: Category }): string[] {
  const { ticker, category } = market;
  if (category === 'synthetics') return [];
  const found = [ticker.slice(0, 3), ticker.slice(-3)].filter((c) => CALENDAR_CURRENCIES.includes(c));
  if (found.length) return [...new Set(found)];
  if (category === 'indices') return [INDEX_CURRENCIES.find(([pattern]) => pattern.test(ticker))?.[1] ?? 'USD'];
  return ['USD'];
}
