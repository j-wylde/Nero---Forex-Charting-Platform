import { describe, expect, it } from 'vitest';
import { detectZone, parseClock, parseCsv, parseDate, readRows, toEvents, zonedToUtc } from '@/lib/calendar/csv';

describe('parseCsv', () => {
  it('handles quotes, doubled quotes, line breaks in a field, BOM and semicolons', () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\n"two\nlines",z\n')).toEqual([['a', 'b'], ['x, y', 'say "hi"'], ['two\nlines', 'z']]);
    expect(parseCsv('a;b\n1;2')).toEqual([['a', 'b'], ['1', '2']]);
  });
});

describe('dates and clocks', () => {
  it('reads common clocks', () => {
    expect(parseClock('8:30am')).toEqual({ h: 8, mi: 30, s: 0 });
    expect(parseClock('12:15 AM')).toEqual({ h: 0, mi: 15, s: 0 });
    expect(parseClock('8:30pm')).toEqual({ h: 20, mi: 30, s: 0 });
    expect(parseClock('20:30:15')).toEqual({ h: 20, mi: 30, s: 15 });
    expect(parseClock('All Day')).toBeNull();
    expect(parseClock('Tentative')).toBeNull();
  });
  it('reads common dates', () => {
    expect(parseDate('2026-03-06')).toEqual({ y: 2026, m: 3, d: 6 });
    expect(parseDate('2026/03/06 08:30')).toMatchObject({ y: 2026, m: 3, d: 6, h: 8, mi: 30 });
    expect(parseDate('2026-03-06T13:30:00Z')).toMatchObject({ h: 13, mi: 30 });
    expect(parseDate('Mar 6, 2026')).toEqual({ y: 2026, m: 3, d: 6 });
    expect(parseDate('Fri Mar 6 2026')).toEqual({ y: 2026, m: 3, d: 6 });
    expect(parseDate('6 Mar 2026')).toEqual({ y: 2026, m: 3, d: 6 });
    expect(parseDate('13/03/2026')).toEqual({ y: 2026, m: 3, d: 13 });
    expect(parseDate('03/06/2026')).toEqual({ y: 2026, m: 3, d: 6 });
    expect(parseDate('03/06/2026', true)).toEqual({ y: 2026, m: 6, d: 3 });
    expect(parseDate('nonsense')).toBeNull();
  });
});

describe('zones', () => {
  it('converts a clock to UTC with daylight saving', () => {
    // New York is UTC-5 in winter, UTC-4 in summer.
    expect(new Date(zonedToUtc({ y: 2026, m: 1, d: 9, h: 8, mi: 30 }, 'America/New_York')).toISOString()).toBe('2026-01-09T13:30:00.000Z');
    expect(new Date(zonedToUtc({ y: 2026, m: 7, d: 10, h: 8, mi: 30 }, 'America/New_York')).toISOString()).toBe('2026-07-10T12:30:00.000Z');
    expect(new Date(zonedToUtc({ y: 2026, m: 7, d: 10, h: 8, mi: 30 }, 'Africa/Lagos')).toISOString()).toBe('2026-07-10T07:30:00.000Z');
    expect(new Date(zonedToUtc({ y: 2026, m: 7, d: 10, h: 8, mi: 30 }, 'UTC')).toISOString()).toBe('2026-07-10T08:30:00.000Z');
  });
});

const header = 'Date,Time,Currency,Impact,Event,Actual,Forecast,Previous';
/** Monthly NFP rows, written as the clock in `zone` would show them. */
function nfpFile(clockAt: (y: number, m: number) => string): string {
  const rows: string[] = [];
  for (let y = 2023; y <= 2025; y++) for (let m = 1; m <= 12; m++) rows.push(`${y}-${String(m).padStart(2, '0')}-07,${clockAt(y, m)},USD,High,Non-Farm Employment Change,151K,150K,143K`);
  return `${header}\n${rows.join('\n')}`;
}

describe('readRows and detectZone', () => {
  it('reads rows, carries a blank time down the same day, and reports missing columns', () => {
    const { rows, skipped } = readRows(`${header}\n2026-03-06,8:30am,USD,High,NFP,1,2,3\n2026-03-06,,USD,Low,Other,,,\n2026-03-06,All Day,EUR,Holiday,Bank Holiday,,,\nbad,,USD,Low,X,,,\n`);
    expect(skipped).toBe(1);
    expect(rows.map((r) => r.impact)).toEqual(['high', 'low', 'holiday']);
    expect(rows[1].civil).toMatchObject({ h: 8, mi: 30 });
    expect(rows[2].clock).toBe(false);
    expect(readRows('foo,bar\n1,2').missing).toEqual(['date', 'currency', 'title']);
  });
  it('finds New York from NFP at 8:30 in winter and summer', () => {
    const { rows } = readRows(nfpFile(() => '8:30am'));
    expect(detectZone(rows)).toMatchObject({ zone: 'America/New_York', share: 1 });
  });
  it('finds UTC from NFP at 13:30 / 12:30', () => {
    const summer = (m: number) => m >= 4 && m <= 10;
    const { rows } = readRows(nfpFile((_, m) => (summer(m) ? '12:30' : '13:30')));
    // Days are the 7th, safely inside both daylight-saving periods for these months.
    expect(detectZone(rows)?.zone).toBe('UTC');
  });
  it('gives up with too few NFP rows', () => {
    expect(detectZone(readRows(`${header}\n2026-03-06,8:30am,USD,High,Non-Farm Employment Change,,,`).rows)).toBeNull();
  });
  it('builds events at UTC times', () => {
    const { rows } = readRows(`${header}\n2026-01-09,8:30am,USD,High,Non-Farm Employment Change,151K,150K,143K`);
    const [e] = toEvents(rows, 'America/New_York');
    expect(new Date(e.time).toISOString()).toBe('2026-01-09T13:30:00.000Z');
    expect(e).toMatchObject({ impact: 'high', actual: '151K', forecast: '150K', previous: '143K' });
  });
});
