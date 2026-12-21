import type { CalendarEvent, Impact } from './feed';

/**
 * Reads an economic-calendar CSV (such as the Forex Factory news dump on Kaggle) into calendar events.
 * The columns are found by header name, so the order does not matter. Clock times in such files carry no
 * zone, so the zone they were written in is either given or found from the file itself (detectZone).
 */

/** RFC 4180 reader: quotes, doubled quotes, line breaks inside a field, BOM, and comma, semicolon or tab. */
export function parseCsv(input: string): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const head = text.slice(0, text.search(/\r?\n/) === -1 ? text.length : text.search(/\r?\n/));
  const count = (c: string) => head.split(c).length - 1;
  const delimiter = [',', ';', '\t'].reduce((best, c) => (count(c) > count(best) ? c : best), ',');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === delimiter) { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.length > 1 || row[0] !== '') rows.push(row);
  return rows;
}

type Field = 'date' | 'time' | 'currency' | 'impact' | 'title' | 'actual' | 'forecast' | 'previous';
const ALIASES: Record<Field, string[]> = {
  date: ['date', 'day', 'datetime', 'timestamp', 'releasedate', 'eventdate', 'dateutc'],
  time: ['time', 'hour', 'releasetime', 'eventtime'],
  currency: ['currency', 'ccy', 'cur', 'symbol'],
  impact: ['impact', 'importance', 'volatility', 'priority', 'folder', 'strength'],
  title: ['event', 'title', 'name', 'news', 'eventname', 'description', 'indicator'],
  actual: ['actual', 'result', 'actualvalue'],
  forecast: ['forecast', 'consensus', 'estimate', 'expected', 'forecastvalue'],
  previous: ['previous', 'prev', 'previousvalue', 'prior'],
};
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Maps each field to its column index, or reports which headers it saw when a needed one is missing. */
export function findColumns(header: string[]): { columns: Partial<Record<Field, number>>; missing: Field[] } {
  const names = header.map(norm);
  const columns: Partial<Record<Field, number>> = {};
  for (const field of Object.keys(ALIASES) as Field[]) {
    const at = names.findIndex((n, i) => ALIASES[field].includes(n) && !Object.values(columns).includes(i));
    if (at !== -1) columns[field] = at;
  }
  const missing = (['date', 'currency', 'title'] as Field[]).filter((f) => columns[f] === undefined);
  return { columns, missing };
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

interface Civil { y: number; m: number; d: number; h?: number; mi?: number; s?: number }

/** Reads a clock such as "8:30am", "08:30", "20:30:15" or "8:30 PM". Null for "All Day", "Tentative" and the like. */
export function parseClock(value: string): { h: number; mi: number; s: number } | null {
  const m = /(\d{1,2})[:.](\d{2})(?::(\d{2}))?\s*([ap])?\.?m?\.?/i.exec(value.trim());
  if (!m) return null;
  let h = +m[1];
  if (m[4]) { h %= 12; if (m[4].toLowerCase() === 'p') h += 12; }
  return h < 24 && +m[2] < 60 ? { h, mi: +m[2], s: +(m[3] ?? 0) } : null;
}

/**
 * Reads a date, with an optional clock: 2026-03-06, 2026/03/06 08:30, 06.03.2026, 3/6/2026, Mar 6, 2026,
 * 6 Mar 2026, Fri Mar 6 2026, 2026-03-06T13:30:00Z. A slash date with two small numbers is read day-first
 * only when `dayFirst` says the file does that.
 */
export function parseDate(value: string, dayFirst = false): Civil | null {
  const v = value.trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s]+(\d{1,2}:\d{2}(?::\d{2})?))?/.exec(v);
  let civil: Civil | null = null;
  if (m) civil = { y: +m[1], m: +m[2], d: +m[3] };
  else if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:[T\s]+(\d{1,2}:\d{2}(?::\d{2})?))?/.exec(v))) {
    const [a, b] = [+m[1], +m[2]];
    const first = a > 12 || dayFirst;
    civil = { y: +m[3], m: first ? b : a, d: first ? a : b };
  } else {
    const name = /([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/i.exec(v);
    const rev = /(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3})[a-z]*\.?,?\s+(\d{4})/i.exec(v);
    if (name && MONTHS.includes(name[1].toLowerCase())) civil = { y: +name[3], m: MONTHS.indexOf(name[1].toLowerCase()) + 1, d: +name[2] };
    else if (rev && MONTHS.includes(rev[2].toLowerCase())) civil = { y: +rev[3], m: MONTHS.indexOf(rev[2].toLowerCase()) + 1, d: +rev[1] };
    m = null;
  }
  if (!civil || civil.m < 1 || civil.m > 12 || civil.d < 1 || civil.d > 31 || civil.y < 1990 || civil.y > 2100) return null;
  const clock = m?.[4] ? parseClock(m[4]) : null;
  return clock ? { ...civil, h: clock.h, mi: clock.mi, s: clock.s } : civil;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function offsetAt(zone: string, utc: number): number {
  let f = formatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    formatters.set(zone, f);
  }
  const p = Object.fromEntries(f.formatToParts(utc).map((x) => [x.type, +x.value]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(utc / 1000) * 1000 - (utc % 1000);
}

/** The UTC time at which a clock in `zone` showed this date and time (the earlier one in a repeated autumn hour). */
export function zonedToUtc(c: Civil, zone: string): number {
  if (zone === 'UTC') return Date.UTC(c.y, c.m - 1, c.d, c.h ?? 0, c.mi ?? 0, c.s ?? 0);
  const wall = Date.UTC(c.y, c.m - 1, c.d, c.h ?? 0, c.mi ?? 0, c.s ?? 0);
  let guess = wall - offsetAt(zone, wall);
  guess = wall - offsetAt(zone, guess);
  return guess;
}

export function isZone(zone: string): boolean {
  try { new Intl.DateTimeFormat('en-US', { timeZone: zone }); return true; } catch { return false; }
}

export function parseImpact(value: string): Impact {
  const v = value.toLowerCase();
  if (/high|red|^3$|ff-impact-red/.test(v)) return 'high';
  if (/med|orange|ora|^2$/.test(v)) return 'medium';
  if (/low|yellow|yel|^1$/.test(v)) return 'low';
  // Gray, "non-economic", "holiday", 0 or empty.
  return 'holiday';
}

export interface ParsedRow { civil: Civil; clock: boolean; currency: string; title: string; impact: Impact; actual: string; forecast: string; previous: string }

export interface ParsedCsv {
  rows: ParsedRow[];
  skipped: number;
  /** Header names found, for a message when a file cannot be read. */
  header: string[];
  missing: string[];
}

/** Reads the rows of a CSV into clock-without-zone events; the zone is applied afterwards by toEvents. */
export function readRows(input: string): ParsedCsv {
  const table = parseCsv(input);
  const header = table[0] ?? [];
  const { columns, missing } = findColumns(header);
  if (missing.length) return { rows: [], skipped: 0, header, missing };
  const body = table.slice(1);
  // A slash date like 03/06/2026 is day-first when any date in the file has a first part above 12.
  const dayFirst = body.slice(0, 5000).some((r) => {
    const m = /^(\d{1,2})[/.-](\d{1,2})[/.-]\d{4}/.exec((r[columns.date!] ?? '').trim());
    return m && +m[1] > 12;
  });
  const cell = (r: string[], f: Field) => (columns[f] === undefined ? '' : (r[columns[f]!] ?? '').trim());
  const rows: ParsedRow[] = [];
  let skipped = 0;
  let lastDate = '';
  let lastClock: { h: number; mi: number; s: number } | null = null;
  for (const r of body) {
    const date = parseDate(cell(r, 'date'), dayFirst);
    const title = cell(r, 'title').slice(0, 160);
    const currency = cell(r, 'currency').toUpperCase().slice(0, 8);
    if (!date || !title || !currency) { skipped++; continue; }
    const key = `${date.y}-${date.m}-${date.d}`;
    // Clock: in its own column, or in the date column; a blank one repeats the row above on the same day.
    const raw = cell(r, 'time');
    let clock = date.h !== undefined ? { h: date.h, mi: date.mi!, s: date.s! } : parseClock(raw);
    if (!clock && raw === '' && key === lastDate) clock = lastClock;
    lastDate = key;
    lastClock = clock;
    rows.push({
      civil: { y: date.y, m: date.m, d: date.d, h: clock?.h, mi: clock?.mi, s: clock?.s }, clock: Boolean(clock),
      currency, title, impact: parseImpact(cell(r, 'impact')),
      actual: cell(r, 'actual').slice(0, 24), forecast: cell(r, 'forecast').slice(0, 24), previous: cell(r, 'previous').slice(0, 24),
    });
  }
  return { rows, skipped, header, missing };
}

const CANDIDATES = [
  'UTC', 'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'America/Toronto', 'Europe/London', 'Europe/Berlin',
  'Europe/Paris', 'Europe/Moscow', 'Europe/Istanbul', 'Africa/Lagos', 'Africa/Johannesburg', 'Asia/Dubai', 'Asia/Tehran',
  'Asia/Kolkata', 'Asia/Singapore', 'Asia/Hong_Kong', 'Asia/Tokyo', 'Australia/Sydney', 'Pacific/Auckland',
  ...Array.from({ length: 25 }, (_, i) => `Etc/GMT${i - 12 === 0 ? '' : i - 12 > 0 ? `+${i - 12}` : `${i - 12}`}`),
];

/**
 * Finds the zone the clock times were written in. US Non-Farm Payrolls is released at 08:30 New York time
 * all year round, so the zone that puts most of the file's NFP rows at 08:30 in New York is the right one.
 * Null when the file has too few such rows or no zone fits.
 */
export function detectZone(rows: ParsedRow[]): { zone: string; share: number; sample: number } | null {
  const nfp = rows.filter((r) => r.clock && r.currency === 'USD' && /non-?farm (employment change|payrolls)/i.test(r.title)).slice(0, 400);
  if (nfp.length < 8) return null;
  const ny = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', hour: 'numeric', minute: 'numeric' });
  let best: { zone: string; share: number; sample: number } | null = null;
  for (const zone of CANDIDATES) {
    let hits = 0;
    for (const r of nfp) {
      const p = Object.fromEntries(ny.formatToParts(zonedToUtc(r.civil, zone)).map((x) => [x.type, +x.value]));
      if (p.hour === 8 && p.minute === 30) hits++;
    }
    const share = hits / nfp.length;
    if (!best || share > best.share) best = { zone, share, sample: nfp.length };
  }
  return best && best.share >= 0.7 ? best : null;
}

/** Turns rows into events at UTC times. Rows without a clock sit at the start of their day in that zone. */
export function toEvents(rows: ParsedRow[], zone: string): CalendarEvent[] {
  const byId = new Map<string, CalendarEvent>();
  for (const r of rows) {
    const time = zonedToUtc(r.civil, zone);
    const id = `${time}|${r.currency}|${r.title}`.slice(0, 400);
    byId.set(id, { id, time, currency: r.currency, title: r.title, impact: r.impact, actual: r.actual, forecast: r.forecast, previous: r.previous });
  }
  return [...byId.values()].sort((a, b) => a.time - b.time);
}
