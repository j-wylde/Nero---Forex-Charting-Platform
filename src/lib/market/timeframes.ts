export type TimeUnit = 's' | 'm' | 'h' | 'D' | 'W' | 'M';

export interface Timeframe {
  /** Canonical id, e.g. "15m", "4h", "1D", "3M". */
  id: string;
  unit: TimeUnit;
  count: number;
}

const UNIT_SECONDS: Record<Exclude<TimeUnit, 'M'>, number> = {
  s: 1,
  m: 60,
  h: 3600,
  D: 86400,
  W: 604800,
};

const LIMITS: Record<TimeUnit, number> = { s: 59, m: 1439, h: 23, D: 365, W: 52, M: 12 };

/**
 * Parses user input such as "7", "7m", "2h", "1D", "3M".
 * "m" is minutes and upper-case "M" is months; a bare number means minutes.
 */
export function parseTimeframe(input: string): Timeframe | null {
  const match = /^\s*(\d{1,4})\s*([smhHdDwWM]?)\s*$/.exec(input);
  if (!match) return null;
  let count = Number(match[1]);
  const raw = match[2] || 'm';
  let unit: TimeUnit;
  if (raw === 'M') unit = 'M';
  else if (raw === 'm') unit = 'm';
  else if (raw === 's') unit = 's';
  else if (raw === 'h' || raw === 'H') unit = 'h';
  else if (raw === 'd' || raw === 'D') unit = 'D';
  else unit = 'W';

  // Normalise whole multiples so "60" and "1h" are the same timeframe.
  if (unit === 's' && count % 60 === 0) [unit, count] = ['m', count / 60];
  if (unit === 'm' && count % 60 === 0) [unit, count] = ['h', count / 60];
  if (unit === 'h' && count % 24 === 0) [unit, count] = ['D', count / 24];

  if (count < 1 || count > LIMITS[unit]) return null;
  return { id: `${count}${unit}`, unit, count };
}

export function requireTimeframe(id: string): Timeframe {
  const tf = parseTimeframe(id);
  if (!tf) throw new Error(`Invalid timeframe: ${id}`);
  return tf;
}

/** Nominal length in seconds. Months use 30 days and are only for estimates. */
export function timeframeSeconds(tf: Timeframe): number {
  return tf.unit === 'M' ? tf.count * 30 * 86400 : tf.count * UNIT_SECONDS[tf.unit];
}

export function timeframeLabel(id: string): string {
  const tf = parseTimeframe(id);
  if (!tf) return id;
  if (tf.unit === 'D' || tf.unit === 'W') return tf.count === 1 ? tf.unit : `${tf.count}${tf.unit}`;
  if (tf.unit === 'M') {
    if (tf.count === 12) return 'Y';
    return tf.count === 1 ? 'M' : `${tf.count}M`;
  }
  if (tf.unit === 'h') return `${tf.count}H`;
  return `${tf.count}${tf.unit}`;
}

function monthStart(time: number, count: number): number {
  const date = new Date(time * 1000);
  const index = date.getUTCFullYear() * 12 + date.getUTCMonth();
  const start = Math.floor(index / count) * count;
  return Date.UTC(Math.floor(start / 12), start % 12, 1) / 1000;
}

/** Monday 1970-01-05, the first Monday after the epoch. */
const FIRST_MONDAY = 4 * 86400;

/**
 * UTC open time of the bar containing `time`. Used when bars are built locally.
 * Sub-day buckets restart at each UTC midnight so odd intervals stay aligned.
 */
export function bucketStart(time: number, tf: Timeframe): number {
  if (tf.unit === 'M') return monthStart(time, tf.count);
  const size = timeframeSeconds(tf);
  if (tf.unit === 'W') return FIRST_MONDAY + Math.floor((time - FIRST_MONDAY) / size) * size;
  if (tf.unit === 'D') return Math.floor(time / size) * size;
  const dayStart = Math.floor(time / 86400) * 86400;
  return dayStart + Math.floor((time - dayStart) / size) * size;
}

/** Open time of the bar following the one that opened at `open`. */
export function nextBarTime(open: number, tf: Timeframe): number {
  if (tf.unit !== 'M') return open + timeframeSeconds(tf);
  // Forex monthly bars open on the evening before the 1st, so find the month
  // the bar belongs to, then keep the same offset from that month's start.
  const belongs = new Date((open + 7 * 86400) * 1000);
  const year = belongs.getUTCFullYear();
  const month = belongs.getUTCMonth();
  const offset = open - Date.UTC(year, month, 1) / 1000;
  return Date.UTC(year, month + tf.count, 1) / 1000 + offset;
}

export const PRESET_TIMEFRAMES: ReadonlyArray<{ group: string; ids: string[] }> = [
  { group: 'Seconds', ids: ['1s', '5s', '15s', '30s'] },
  { group: 'Minutes', ids: ['1m', '3m', '5m', '15m', '30m', '45m'] },
  { group: 'Hours', ids: ['1h', '2h', '3h', '4h', '6h', '8h', '12h'] },
  { group: 'Days and above', ids: ['1D', '1W', '1M', '3M', '12M'] },
];
