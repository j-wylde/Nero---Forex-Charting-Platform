import 'server-only';
import { FASTFOREX_API_URL, FASTFOREX_STREAM_SYMBOLS, FASTFOREX_WS_URL } from '../fastforex/protocol';
import { MarketError } from '../types';
import { fetchJson, RateLimiter } from './http';

const env = (name: string) => process.env[name]?.trim() || '';

export const fastforexConfigured = () => Boolean(env('FASTFOREX_API_KEY')) && env('DISABLE_FASTFOREX') !== 'true';
export const fastforexKey = () => env('FASTFOREX_API_KEY');
export const fastforexApiUrl = () => (env('FASTFOREX_API_URL') || FASTFOREX_API_URL).replace(/\/$/, '');
export const fastforexWsUrl = () => env('FASTFOREX_WS_URL') || FASTFOREX_WS_URL;
export const fastforexSymbolLimit = () => {
  const n = Number(env('FASTFOREX_STREAM_SYMBOLS'));
  return Number.isInteger(n) && n > 0 ? n : FASTFOREX_STREAM_SYMBOLS;
};

// FastForex publishes no request limit, so calls are paced politely.
let limiter = new RateLimiter(10, 5);

/** Forgets the request budget. Used by tests. */
export function resetFastforexClient() {
  limiter = new RateLimiter(10, 5);
}

/** A GET with the key in a header, never in the address. */
export function fastforexGet<T>(path: string, query: Record<string, string> = {}): Promise<T> {
  const wait = limiter.take();
  if (wait) throw new MarketError('rate_limited', 'Too many FastForex requests', wait);
  const text = new URLSearchParams(query).toString();
  return fetchJson<T>('fastforex', `${fastforexApiUrl()}${path}${text ? `?${text}` : ''}`, {
    headers: { 'X-API-KEY': fastforexKey(), Accept: 'application/json' },
  });
}
