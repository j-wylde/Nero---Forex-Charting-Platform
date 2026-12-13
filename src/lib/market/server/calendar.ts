import 'server-only';
import { parseCalendarFeed, type CalendarEvent, type CalendarResponse } from '@/lib/calendar/feed';
import { MarketError } from '../types';
import { saveToArchive } from './calendarArchive';

const DEFAULT_URL = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json';
/** The publisher limits how often the export may be downloaded. */
const FRESH_MS = 60 * 60_000;
const RETRY_MS = 5 * 60_000;

let saved: { events: CalendarEvent[]; fetchedAt: number } | null = null;
let pending: Promise<void> | null = null;
let failure: { error: MarketError; until: number } | null = null;

async function download(now: number) {
  let response: Response;
  try {
    response = await fetch(process.env.CALENDAR_FEED_URL || DEFAULT_URL, {
      cache: 'no-store',
      headers: { Accept: 'application/json', 'User-Agent': 'ChartingPips calendar' },
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    throw new MarketError('upstream', 'The economic calendar feed was unreachable');
  }
  if (response.status === 429) throw new MarketError('rate_limited', 'The calendar feed asked to slow down', 300);
  if (!response.ok) throw new MarketError('upstream', `The calendar feed returned HTTP ${response.status}`);
  const events = parseCalendarFeed(await response.json().catch(() => null));
  if (!events.length) throw new MarketError('upstream', 'The calendar feed returned no readable events');
  saved = { events, fetchedAt: now };
  await saveToArchive(events);
}

/** This week's economic events, read from the feed at most once an hour. */
export async function getCalendar(now = Date.now()): Promise<CalendarResponse> {
  if (process.env.DISABLE_CALENDAR === '1') {
    throw new MarketError('not_configured', 'The economic calendar is switched off on this server');
  }
  const fresh = () => saved !== null && now - saved.fetchedAt < FRESH_MS;
  if (!fresh()) {
    if (!failure || now >= failure.until) {
      pending ??= download(now)
        .then(() => { failure = null; })
        .catch((error: MarketError) => { failure = { error, until: now + RETRY_MS }; })
        .finally(() => { pending = null; });
      await pending;
    }
  }
  if (!saved) throw failure?.error ?? new MarketError('upstream', 'The economic calendar is unavailable');
  return { ...saved, stale: !fresh() };
}

export function resetCalendar() {
  saved = null;
  pending = null;
  failure = null;
}
