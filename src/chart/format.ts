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

/**
 * Crosshair and axis labels use one weekday-first format:
 *  intraday (1s up to the highest hourly chart): "Fri 11 Dec '26  16:00" (two spaces before the time)
 *  daily and larger:                              "Thu 22 Sep '26"
 * Daily bars are labelled with their trading date: forex bars open the previous
 * evening in UTC, so shift half a day before taking the date.
 */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function datePart(at: number, zone: string): string {
  const parts = formatter(zone, { weekday: 'short', day: 'numeric', month: 'numeric', year: '2-digit' }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  // Fixed month names: some ICU versions spell September "Sept".
  return `${get('weekday')} ${Number(get('day'))} ${MONTHS[Number(get('month')) - 1] ?? ''} '${get('year')}`;
}

export function formatTime(time: number, timeZone: string, daily: boolean, seconds = false): string {
  if (daily) return datePart((time + 43200) * 1000, 'UTC');
  const clock: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', ...(seconds ? { second: '2-digit' } : {}) };
  return `${datePart(time * 1000, timeZone)}  ${formatter(timeZone, clock).format(time * 1000)}`;
}

/** `kind` follows the chart library's tick mark types: year, month, day, time, seconds. */
export function formatTick(time: number, kind: number, timeZone: string, daily: boolean): string {
  const zone = daily ? 'UTC' : timeZone;
  const at = (daily ? time + 43200 : time) * 1000;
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
