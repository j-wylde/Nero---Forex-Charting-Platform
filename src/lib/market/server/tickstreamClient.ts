import 'server-only';
import {
  TICKSTREAM_API_URL, TICKSTREAM_FREE_DELAY, TICKSTREAM_FREE_HISTORY_DAYS, TICKSTREAM_FREE_SYMBOLS,
  TICKSTREAM_STREAM_URL, type TickstreamPlan,
} from '../tickstream/protocol';
import { fetchJson } from './http';

const env = (name: string) => process.env[name]?.trim() || '';

export const tickstreamConfigured = () => Boolean(env('TICKSTREAM_API_KEY')) && env('DISABLE_TICKSTREAM') !== 'true';
export const tickstreamKey = () => env('TICKSTREAM_API_KEY');
export const tickstreamApiUrl = () => (env('TICKSTREAM_API_URL') || TICKSTREAM_API_URL).replace(/\/$/, '');
export const tickstreamStreamUrl = () => env('TICKSTREAM_STREAM_URL') || TICKSTREAM_STREAM_URL;

export const tickstreamPlan = (): TickstreamPlan => (env('TICKSTREAM_PLAN').toLowerCase() === 'realtime' ? 'realtime' : 'free');
/** Seconds the prices lag the market on this plan. */
export const tickstreamDelay = () => (tickstreamPlan() === 'free' ? TICKSTREAM_FREE_DELAY : 0);
export const tickstreamHistoryDays = () => {
  const days = Number(env('TICKSTREAM_HISTORY_DAYS'));
  return Number.isFinite(days) && days > 0 ? days : TICKSTREAM_FREE_HISTORY_DAYS;
};
export const tickstreamSymbolLimit = () => (tickstreamPlan() === 'free' ? TICKSTREAM_FREE_SYMBOLS : 25);

/** A GET with the key in the Authorization header, never in the address. */
export function tickstreamGet<T>(path: string, query: Record<string, string>): Promise<T> {
  return fetchJson<T>('tickstream', `${tickstreamApiUrl()}${path}?${new URLSearchParams(query)}`, {
    headers: { Authorization: `Bearer ${tickstreamKey()}`, Accept: 'application/json' },
  });
}
