import type { Category } from './types';

/** Wall-clock parts of an instant in a named timezone. */
export function zonedParts(time: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(time * 1000));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return { day, minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}

export type MarketState = 'open' | 'closed' | 'unknown';

/**
 * Regular weekly schedule only. Exchange holidays are not modelled, so the
 * provider's feed stays the authority; indices and commodities report
 * "unknown" outside the weekend because their daily breaks differ by venue.
 */
export function marketState(category: Category, time: number): MarketState {
  if (category === 'crypto' || category === 'synthetics') return 'open';
  const ny = zonedParts(time, 'America/New_York');
  const afterClose = ny.minutes >= 17 * 60;
  const weekend = ny.day === 6 || (ny.day === 5 && afterClose) || (ny.day === 0 && !afterClose);
  if (weekend) return 'closed';
  if (category === 'forex') return 'open';
  if (category === 'stocks' || category === 'etfs') {
    if (ny.day === 0) return 'closed';
    return ny.minutes >= 9 * 60 + 30 && ny.minutes < 16 * 60 ? 'open' : 'closed';
  }
  return 'unknown';
}
