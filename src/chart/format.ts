export const formatPrice = (value: number, precision: number) =>
  Number.isFinite(value) ? value.toFixed(precision) : '—';

export function formatCompact(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${(value / 1e3).toFixed(2)}K`;
  return abs >= 100 ? value.toFixed(0) : value.toFixed(2);
}

export const TIMEZONES = [
  { id: 'UTC', label: 'UTC' },
  { id: 'local', label: 'This device' },
  { id: 'America/New_York', label: 'New York' },
  { id: 'Europe/London', label: 'London' },
  { id: 'Africa/Lagos', label: 'Lagos' },
  { id: 'Europe/Berlin', label: 'Frankfurt' },
  { id: 'Asia/Dubai', label: 'Dubai' },
  { id: 'Asia/Tokyo', label: 'Tokyo' },
  { id: 'Australia/Sydney', label: 'Sydney' },
];

const cache = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = timeZone + JSON.stringify(options);
  let hit = cache.get(key);
  if (!hit) {
    hit = new Intl.DateTimeFormat('en-GB', { ...options, timeZone: timeZone === 'local' ? undefined : timeZone });
    cache.set(key, hit);
  }
  return hit;
}

/** Monday-based week number of the calendar date `time` falls on in `timeZone`. */
function weekOf(time: number, timeZone: string): number {
  const parts = formatter(timeZone, { year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short' }).formatToParts(time * 1000);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const sinceMonday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(get('weekday'));
  const day = Date.UTC(Number(get('year')), Number(get('month')) - 1, Number(get('day')));
  return Math.floor((day / 86_400_000 - sinceMonday) / 7);
}

/**
 * Whether an intraday bar belongs to the same Monday-to-Sunday week as `reference`
 * (the present, or the replay clock). Those bars are named by weekday rather than date.
 */
export function inCurrentWeek(time: number, timeZone: string, reference: number): boolean {
  return Number.isFinite(reference) && weekOf(time, timeZone) === weekOf(reference, timeZone);
}

/**
 * Daily and larger bars are labelled with their trading date: forex bars open
 * the previous evening in UTC, so shift half a day before taking the date.
 * Intraday bars of the current week read "Mon, 17:00" instead of "09 Nov, 17:00".
 */
export function formatTime(time: number, timeZone: string, daily: boolean, seconds = false, reference = Date.now() / 1000): string {
  if (daily) {
    return formatter('UTC', { day: '2-digit', month: 'short', year: '2-digit' }).format((time + 43200) * 1000);
  }
  const clock: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', ...(seconds ? { second: '2-digit' } : {}) };
  if (inCurrentWeek(time, timeZone, reference)) {
    return `${formatter(timeZone, { weekday: 'short' }).format(time * 1000)}, ${formatter(timeZone, clock).format(time * 1000)}`;
  }
  return formatter(timeZone, { day: '2-digit', month: 'short', ...clock }).format(time * 1000);
}

/** `kind` follows the chart library's tick mark types: year, month, day, time, seconds. */
export function formatTick(time: number, kind: number, timeZone: string, daily: boolean, reference = Date.now() / 1000): string {
  const zone = daily ? 'UTC' : timeZone;
  const at = (daily ? time + 43200 : time) * 1000;
  // A day mark in the current week names the weekday, matching the crosshair label.
  if (kind === 2 && !daily && inCurrentWeek(time, zone, reference)) return formatter(zone, { weekday: 'short' }).format(at);
  const options: Intl.DateTimeFormatOptions =
    kind === 0 ? { year: 'numeric' }
    : kind === 1 ? { month: 'short' }
    : kind === 2 ? { day: 'numeric' }
    : { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', ...(kind === 4 ? { second: '2-digit' } : {}) };
  return formatter(zone, options).format(at);
}

export function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const days = Math.floor(s / 86400);
  const hh = Math.floor((s % 86400) / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  if (days) return `${days}d ${hh}h`;
  return hh ? `${hh}:${mm}:${ss}` : `${mm}:${ss}`;
}
