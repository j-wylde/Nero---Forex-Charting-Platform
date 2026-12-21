import 'server-only';
import { BIQUOTE_API_URL } from '../biquote/protocol';
import { MarketError } from '../types';
import { RateLimiter } from './http';

const env = (name: string) => process.env[name]?.trim() || '';

/** No key is needed, so the provider is on unless switched off. */
export const biquoteConfigured = () => env('DISABLE_BIQUOTE') !== 'true';
export const biquoteApiUrl = () => (env('BIQUOTE_API_URL') || BIQUOTE_API_URL).replace(/\/$/, '');

// BiQuote allows 15,000 requests a minute per address; this stays far below it.
let limiter = new RateLimiter(40, 15);

/** Forgets the request budget. Used by tests. */
export function resetBiquoteClient() {
  limiter = new RateLimiter(40, 15);
}

/** Values may repeat: BiQuote's batch endpoint wants `symbols=A&symbols=B`. */
export type BiquoteQuery = Record<string, string | string[]>;

export async function biquoteGet(path: string, query: BiquoteQuery = {}, symbol?: string): Promise<unknown> {
  const wait = limiter.take();
  if (wait) throw new MarketError('rate_limited', 'Too many BiQuote requests', wait);
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) for (const v of Array.isArray(value) ? value : [value]) params.append(name, v);
  const text = params.toString();
  let response: Response;
  try {
    response = await fetch(`${biquoteApiUrl()}${path}${text ? `?${text}` : ''}`, {
      cache: 'no-store', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(12_000),
    });
  } catch (error) {
    throw new MarketError('upstream', `BiQuote ${error instanceof Error && error.name === 'TimeoutError' ? 'timed out' : 'was unreachable'}`);
  }
  if (response.status === 404) {
    throw new MarketError('unsupported', `BiQuote has no recent prices for ${symbol ?? 'this market'}`);
  }
  if (response.status === 429) throw new MarketError('rate_limited', 'BiQuote rate limit reached', Number(response.headers.get('retry-after')) || 60);
  if (response.status === 400) throw new MarketError('bad_request', 'BiQuote rejected the request');
  if (!response.ok) throw new MarketError('upstream', `BiQuote returned HTTP ${response.status}`);
  try {
    return await response.json();
  } catch {
    throw new MarketError('upstream', 'BiQuote returned an unreadable response');
  }
}
