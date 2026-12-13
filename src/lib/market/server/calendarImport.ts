import 'server-only';
import type { CalendarEvent, Impact } from '@/lib/calendar/feed';
import { MarketError } from '../types';
import { archiveDay, saveDays } from './calendarArchive';

/**
 * Past calendar weeks, from the JBlanked News API (https://www.jblanked.com/news/api/docs/calendar/).
 * A replay of any past date loads the whole Monday-to-Sunday week around it once, saves it in the
 * calendar archive, and never asks again for those days. The API allows one request per second and
 * costs a credit per request, so one week per request is the cheapest way to cover a replay.
 * The key is server only (`JBLANKED_API_KEY`).
 */
const BASE = 'https://www.jblanked.com/news/api';
const DAY = 86_400_000;
const GAP_MS = 1_100;

const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const IMPACTS: Record<string, Impact> = { high: 'high', medium: 'medium', low: 'low' };

interface RawEvent { Name?: unknown; Currency?: unknown; Date?: unknown; Impact?: unknown; Actual?: unknown; Forecast?: unknown; Previous?: unknown }

const text = (v: unknown) => (v === null || v === undefined ? '' : String(v).slice(0, 24));

/** "2026.03.02 13:30:00" read as UTC (the request asks for the UTC time zone). Null when it is not a date. */
function timeOf(value: unknown): number | null {
  const m = /^(\d{4})[.-](\d{2})[.-](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(typeof value === 'string' ? value : '');
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0)) : null;
}

export function parseJblanked(raw: unknown): CalendarEvent[] {
  if (!Array.isArray(raw)) return [];
  const events: CalendarEvent[] = [];
  for (const item of raw as RawEvent[]) {
    const time = timeOf(item?.Date);
    const title = typeof item?.Name === 'string' ? item.Name.trim().slice(0, 160) : '';
    const currency = typeof item?.Currency === 'string' ? item.Currency.trim().slice(0, 8) : '';
    if (time === null || !title || !currency) continue;
    events.push({
      id: `${time}|${currency}|${title}`.slice(0, 400), time, currency, title,
      // "None" is an event without a rating, such as a holiday.
      impact: IMPACTS[String(item.Impact ?? '').toLowerCase()] ?? 'holiday',
      actual: text(item.Actual), forecast: text(item.Forecast), previous: text(item.Previous),
    });
  }
  return events.sort((a, b) => a.time - b.time);
}

let last = 0;
const pending = new Map<string, Promise<void>>();

async function fetchWeek(monday: number, now: number): Promise<void> {
  const key = process.env.JBLANKED_API_KEY?.trim();
  if (!key) throw new MarketError('not_configured', 'Add JBLANKED_API_KEY to .env.local and restart to load calendar history');
  const source = process.env.JBLANKED_CALENDAR_SOURCE?.trim() || 'forex-factory';
  if (!/^[a-z-]+$/.test(source)) throw new MarketError('bad_request', 'JBLANKED_CALENDAR_SOURCE is not a source name');
  // One request per second: wait for our turn rather than fail.
  const wait = last + GAP_MS - Date.now();
  last = Math.max(last, Date.now()) + (wait > 0 ? wait : 0);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  const next = monday + 7 * DAY;
  const url = `${BASE}/${source}/calendar/range/?${new URLSearchParams({ from: dayOf(monday), to: dayOf(next), timezone: 'UTC' })}`;
  let response: Response;
  try {
    response = await fetch(url, { cache: 'no-store', headers: { Authorization: `Api-Key ${key}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new MarketError('upstream', 'The JBlanked News API could not be reached');
  }
  if (response.status === 401 || response.status === 403) {
    // The key can be valid and still refused: the account has no credits or free uses left. Pass on JBlanked's own words.
    const said = (await response.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 160);
    throw new MarketError('forbidden', `JBlanked answered HTTP ${response.status}${said ? `: ${said}` : ''}. The key is read, so check the credits and free uses on your JBlanked profile (this request uses a credit)`);
  }
  if (response.status === 429) throw new MarketError('rate_limited', 'JBlanked rate limit reached. Try again in a moment', 2);
  if (!response.ok) throw new MarketError('upstream', `The JBlanked News API answered HTTP ${response.status}`);
  const body = (await response.json().catch(() => null)) as unknown;
  if (!Array.isArray(body)) throw new MarketError('upstream', 'The JBlanked News API sent an unexpected reply');
  const inWeek = parseJblanked(body).filter((e) => e.time >= monday && e.time < next);
  // Days that have not happened yet stay unsaved, so they are read again once they have.
  const today = now - (now % DAY);
  const days = Array.from({ length: 7 }, (_, i) => monday + i * DAY).filter((d) => d < today).map(dayOf);
  await saveDays(inWeek, days);
}

/**
 * Makes sure the week around `day` ("YYYY-MM-DD") is in the archive, reading it from JBlanked if not.
 * Returns once the day can be served from the archive.
 */
export async function ensureDay(day: string, now = Date.now()): Promise<void> {
  const at = Date.parse(`${day}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(at)) throw new MarketError('bad_request', 'The day must look like 2026-03-02');
  if (at > now) throw new MarketError('bad_request', 'That day has not happened yet');
  if ((await archiveDay(day)).covered) return;
  // Monday of that week, UTC.
  const monday = at - ((new Date(at).getUTCDay() + 6) % 7) * DAY;
  const key = dayOf(monday);
  const running = pending.get(key) ?? fetchWeek(monday, now).finally(() => pending.delete(key));
  pending.set(key, running);
  await running;
}
