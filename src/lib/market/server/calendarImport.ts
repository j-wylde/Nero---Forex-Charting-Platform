import 'server-only';
import type { CalendarEvent } from '@/lib/calendar/feed';
// @ts-expect-error plain JS module shared with scripts/import-forexfactory.mjs
import { dayParam, isChallenge, parseForexFactoryDay } from '../../../../scripts/lib/forexFactory.mjs';
import { MarketError } from '../types';
import { archiveDay, saveDay } from './calendarArchive';

/** One page at a time, and not faster than a person clicking: the site restricts automated use. */
const MIN_GAP_MS = 6_000;
let last = 0;

/**
 * Reads one past day from Forex Factory when the owner asks for it, and saves it for replay.
 * Stops at any block or bot check; it never tries to get around one. For personal use only.
 */
export async function importDay(day: string, now = Date.now()): Promise<{ events: number }> {
  if (process.env.DISABLE_CALENDAR_IMPORT === '1') throw new MarketError('not_configured', 'Importing calendar days is switched off on this server');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) throw new MarketError('bad_request', 'The day must look like 2026-03-02');
  if (Date.parse(`${day}T00:00:00Z`) > now) throw new MarketError('bad_request', 'That day has not happened yet');
  if ((await archiveDay(day)).covered) return { events: 0 };
  const wait = last + MIN_GAP_MS - now;
  if (wait > 0) throw new MarketError('rate_limited', 'Wait a few seconds before loading another day', Math.ceil(wait / 1000));
  last = now;
  let response: Response;
  try {
    response = await fetch(`https://www.forexfactory.com/calendar?day=${dayParam(day)}`, {
      cache: 'no-store',
      headers: { 'User-Agent': 'ChartingPips personal calendar import', Accept: 'text/html', Cookie: 'fftimezone=Etc/UTC' },
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new MarketError('upstream', 'Forex Factory could not be reached from this server');
  }
  const html = await response.text();
  if (!response.ok || isChallenge(html)) {
    throw new MarketError('upstream', `Forex Factory refused the request (HTTP ${response.status}). It blocks automated reads; save the page from your browser and use scripts/import-forexfactory.mjs --file instead`);
  }
  const events: CalendarEvent[] = parseForexFactoryDay(html, day, 0);
  if (!events.length) throw new MarketError('upstream', 'The page had no calendar rows. Forex Factory may have changed its markup');
  await saveDay(events, day);
  return { events: events.length };
}
