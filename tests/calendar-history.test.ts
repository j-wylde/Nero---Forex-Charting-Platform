import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const { historyDay, historyRanges } = await import('@/lib/market/server/calendarHistory');
const { POST } = await import('@/app/api/market/calendar/import/route');

let dir = '';
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hist-'));
  process.env.CALENDAR_HISTORY_DIR = dir;
});
afterEach(async () => {
  delete process.env.CALENDAR_HISTORY_DIR;
  delete process.env.DISABLE_CALENDAR_IMPORT;
  await rm(dir, { recursive: true, force: true });
});

const header = 'Date,Time,Currency,Impact,Event,Actual,Forecast,Previous';
const post = (csv: string, query = '') => POST(new Request(`http://localhost/api/market/calendar/import${query}`, { method: 'POST', body: csv, headers: { 'x-forwarded-for': String(Math.random()) } }));

describe('calendar import route and history', () => {
  it('imports a CSV, converts the zone, and serves each day, covering empty days in the range', async () => {
    const csv = `${header}\n2026-01-09,8:30am,USD,High,Non-Farm Employment Change,151K,150K,143K\n2026-01-12,10:00am,EUR,Low,Some Speech,,,\n`;
    const res = await post(csv, '?timeZone=America/New_York');
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ events: 2, from: '2026-01-09', to: '2026-01-12', zone: 'America/New_York', zoneSource: 'given' });
    const fri = await historyDay('2026-01-09');
    expect(fri.covered).toBe(true);
    expect(new Date(fri.events.find((e) => e.currency === 'USD')!.time).toISOString()).toBe('2026-01-09T13:30:00.000Z');
    expect(fri.events.find((e) => e.currency === 'USD')!.actual).toBe('151K');
    // A Saturday inside the range is covered, with no events of its own.
    expect((await historyDay('2026-01-10')).covered).toBe(true);
    expect((await historyDay('2026-01-13')).covered).toBe(false);
    expect((await historyDay('2025-12-01')).covered).toBe(false);
  });

  it('joins a second import to the first and keeps both ranges', async () => {
    await post(`${header}\n2026-01-09,8:30am,USD,High,A,,,\n`, '?timeZone=UTC');
    await post(`${header}\n2026-01-10,8:30am,USD,High,B,,,\n`, '?timeZone=UTC');
    await post(`${header}\n2026-03-02,8:30am,USD,High,C,,,\n`, '?timeZone=UTC');
    expect(await historyRanges()).toEqual([{ from: '2026-01-09', to: '2026-01-10' }, { from: '2026-03-02', to: '2026-03-02' }]);
  });

  it('reads the month across a month boundary for a day near its edge', async () => {
    await post(`${header}\n2026-01-31,23:30,JPY,Low,Late,,,\n2026-02-01,00:30,JPY,Low,Early,,,\n`, '?timeZone=UTC');
    const day = await historyDay('2026-02-01');
    expect(day.events.map((e) => e.title).sort()).toEqual(['Early', 'Late']);
  });

  it('says what is wrong with an unreadable file, a bad zone, and a disabled server', async () => {
    const bad = await post('foo,bar\n1,2');
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.message).toContain('columns are: foo, bar');
    expect((await post(`${header}\n2026-01-09,8:30am,USD,High,A,,,`, '?timeZone=Mars/Base')).status).toBe(400);
    expect((await post(`${header}\nnot a date,,USD,High,A,,,`)).status).toBe(400);
    process.env.DISABLE_CALENDAR_IMPORT = '1';
    expect((await post(`${header}\n2026-01-09,8:30am,USD,High,A,,,`)).status).toBe(403);
  });
});
