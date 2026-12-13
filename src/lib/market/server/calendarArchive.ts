import 'server-only';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { coveredDays, dayKey, type CalendarEvent } from '@/lib/calendar/feed';

/**
 * Every week the feed returns is kept, so a replay of a date from then on can show that day's
 * events. The feed itself only has the current week, so dates before the first saved week have
 * no data and are reported as such. Saved to a local file; hosts whose disk is not kept between
 * runs lose it. `DISABLE_CALENDAR_ARCHIVE=1` turns saving off.
 */
const MAX_EVENTS = 40_000;

interface Archive { events: CalendarEvent[]; days: string[] }

const file = () => process.env.CALENDAR_ARCHIVE_FILE || path.join(process.cwd(), '.data', 'calendar-archive.json');

export async function readArchive(): Promise<Archive> {
  try {
    const raw = JSON.parse(await readFile(file(), 'utf8')) as Partial<Archive>;
    return {
      events: Array.isArray(raw.events) ? raw.events : [],
      days: Array.isArray(raw.days) ? raw.days.filter((d): d is string => typeof d === 'string') : [],
    };
  } catch {
    return { events: [], days: [] };
  }
}

/** Merges one download into the archive. Never throws: saving history must not break the live calendar. */
export async function saveToArchive(events: CalendarEvent[]): Promise<void> {
  if (process.env.DISABLE_CALENDAR_ARCHIVE === '1' || !events.length) return;
  try {
    const old = await readArchive();
    const byId = new Map(old.events.map((e) => [e.id, e]));
    // A later download carries the latest forecast and previous values.
    // Keeps an imported actual result when the weekly feed repeats the event without one.
    for (const e of events) byId.set(e.id, { ...byId.get(e.id), ...e });
    const merged = [...byId.values()].sort((a, b) => a.time - b.time).slice(-MAX_EVENTS);
    const days = [...new Set([...old.days, ...coveredDays(events)])].sort();
    await mkdir(path.dirname(file()), { recursive: true });
    const temp = `${file()}.tmp`;
    await writeFile(temp, JSON.stringify({ events: merged, days }));
    await rename(temp, file());
  } catch {
    // Read-only disk or similar: the calendar keeps working without history.
  }
}

/** Saved events between two times, and whether every UTC day of that range was covered. */
export async function archiveRange(from: number, to: number): Promise<{ events: CalendarEvent[]; covered: boolean }> {
  const { events, days } = await readArchive();
  const covered = new Set(days);
  let ok = to >= from;
  for (let t = Math.floor(from / 86_400_000) * 86_400_000; t <= to && ok; t += 86_400_000) if (!covered.has(dayKey(t))) ok = false;
  return { events: events.filter((e) => e.time >= from && e.time <= to), covered: ok };
}
