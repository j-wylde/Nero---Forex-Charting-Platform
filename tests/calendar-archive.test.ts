import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { coveredDays, type CalendarEvent } from '@/lib/calendar/feed';
import { archiveRange, saveToArchive } from '@/lib/market/server/calendarArchive';

const ev = (iso: string, title: string, forecast = ''): CalendarEvent => {
  const time = Date.parse(iso);
  return { id: `${time}|USD|${title}`, time, currency: 'USD', title, impact: 'high', forecast, previous: '' };
};
let dir = '';
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'cal-'));
  process.env.CALENDAR_ARCHIVE_FILE = path.join(dir, 'a.json');
});
afterEach(async () => {
  delete process.env.CALENDAR_ARCHIVE_FILE;
  await rm(dir, { recursive: true, force: true });
});

describe('calendar archive', () => {
  const week = [ev('2026-03-02T13:30:00Z', 'NFP'), ev('2026-03-04T19:00:00Z', 'FOMC'), ev('2026-03-06T13:30:00Z', 'CPI')];

  it('lists the days a download spoke for', () => {
    expect(coveredDays(week)).toEqual(['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06']);
  });
  it('returns saved events for a covered day and says so', async () => {
    await saveToArchive(week);
    const r = await archiveRange(Date.parse('2026-03-02T00:00:00Z'), Date.parse('2026-03-02T23:59:59Z'));
    expect(r.covered).toBe(true);
    expect(r.events.map((e) => e.title)).toEqual(['NFP']);
  });
  it('reports days it never saw as not covered, without inventing events', async () => {
    await saveToArchive(week);
    const r = await archiveRange(Date.parse('2026-02-10T00:00:00Z'), Date.parse('2026-02-11T00:00:00Z'));
    expect(r).toEqual({ events: [], covered: false });
  });
  it('merges weeks and keeps the latest forecast', async () => {
    await saveToArchive(week);
    await saveToArchive([ev('2026-03-02T13:30:00Z', 'NFP', '180K'), ev('2026-03-10T13:30:00Z', 'PPI')]);
    const r = await archiveRange(Date.parse('2026-03-02T00:00:00Z'), Date.parse('2026-03-10T23:59:59Z'));
    expect(r.events.map((e) => e.title)).toEqual(['NFP', 'FOMC', 'CPI', 'PPI']);
    expect(r.events[0].forecast).toBe('180K');
  });
  it('has nothing before anything is saved', async () => {
    expect((await archiveRange(0, 86_400_000)).covered).toBe(false);
  });
});
