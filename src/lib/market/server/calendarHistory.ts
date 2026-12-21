import 'server-only';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { dayKey, type CalendarEvent } from '@/lib/calendar/feed';

/**
 * Past economic calendar imported from a CSV, kept as one small file per month so that a replay reads
 * only the month it is on, however many years were imported. `index.json` lists the day ranges that
 * were imported, so a day inside one counts as covered even when it had no events.
 */
const dir = () => process.env.CALENDAR_HISTORY_DIR || path.join(process.cwd(), '.data', 'calendar-history');
const DAY = 86_400_000;
const MARGIN = 14 * 3_600_000;

interface Range { from: string; to: string }

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try { return JSON.parse(await readFile(file, 'utf8')) as T; } catch { return fallback; }
}

async function writeJson(file: string, value: unknown) {
  await mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  await writeFile(temp, JSON.stringify(value));
  await rename(temp, file);
}

const monthOf = (time: number) => new Date(time).toISOString().slice(0, 7);

export async function historyRanges(): Promise<Range[]> {
  return (await readJson<{ ranges?: Range[] }>(path.join(dir(), 'index.json'), {})).ranges ?? [];
}

/** Merges events into the monthly files and records the day range the file spoke for. Returns the months written. */
export async function saveHistory(events: CalendarEvent[]): Promise<{ months: number; from: string; to: string }> {
  if (!events.length) throw new Error('No events to save');
  const byMonth = new Map<string, CalendarEvent[]>();
  for (const e of events) {
    const m = monthOf(e.time);
    byMonth.set(m, [...(byMonth.get(m) ?? []), e]);
  }
  for (const [month, list] of byMonth) {
    const file = path.join(dir(), `${month}.json`);
    const old = await readJson<CalendarEvent[]>(file, []);
    const byId = new Map(old.map((e) => [e.id, e]));
    for (const e of list) byId.set(e.id, e);
    await writeJson(file, [...byId.values()].sort((a, b) => a.time - b.time));
  }
  const from = dayKey(events[0].time);
  const to = dayKey(events[events.length - 1].time);
  // Merge with the ranges already there, joining ranges that touch or overlap.
  const merged: Range[] = [];
  for (const r of [...(await historyRanges()), { from, to }].sort((a, b) => a.from.localeCompare(b.from))) {
    const last = merged[merged.length - 1];
    if (last && Date.parse(r.from) <= Date.parse(last.to) + DAY) last.to = r.to > last.to ? r.to : last.to;
    else merged.push({ ...r });
  }
  await writeJson(path.join(dir(), 'index.json'), { ranges: merged });
  return { months: byMonth.size, from, to };
}

/** Imported events around one UTC day ("YYYY-MM-DD"), and whether an import covers that day. */
export async function historyDay(day: string): Promise<{ events: CalendarEvent[]; covered: boolean }> {
  const covered = (await historyRanges()).some((r) => day >= r.from && day <= r.to);
  if (!covered) return { events: [], covered };
  const start = Date.parse(`${day}T00:00:00Z`);
  const months = new Set([monthOf(start - MARGIN), monthOf(start + DAY + MARGIN)]);
  const lists = await Promise.all([...months].map((m) => readJson<CalendarEvent[]>(path.join(dir(), `${m}.json`), [])));
  return { events: lists.flat().filter((e) => e.time >= start - MARGIN && e.time < start + DAY + MARGIN), covered };
}
