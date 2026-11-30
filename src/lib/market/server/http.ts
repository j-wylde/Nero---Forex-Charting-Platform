import 'server-only';
import { MarketError, type ProviderId } from '../types';

/** Token bucket that keeps outbound calls inside a provider's published limit. */
export class RateLimiter {
  private tokens: number;
  private updated: number;

  constructor(
    private capacity: number,
    private refillPerSecond: number,
    private now: () => number = Date.now,
  ) {
    this.tokens = capacity;
    this.updated = now();
  }

  /** Takes `cost` tokens, or returns the seconds to wait if there are too few. */
  take(cost = 1): number {
    const time = this.now();
    this.tokens = Math.min(
      this.capacity,
      this.tokens + ((time - this.updated) / 1000) * this.refillPerSecond,
    );
    this.updated = time;
    if (this.tokens >= cost) {
      this.tokens -= cost;
      return 0;
    }
    return Math.ceil((cost - this.tokens) / this.refillPerSecond);
  }
}

/** Fetches JSON and maps transport and HTTP failures onto MarketError. */
export async function fetchJson<T>(
  provider: ProviderId,
  url: string,
  init: RequestInit = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, cache: 'no-store', signal: init.signal ?? AbortSignal.timeout(12_000) });
  } catch (error) {
    // The URL is deliberately omitted: some providers carry keys in the query.
    const reason = error instanceof Error && error.name === 'TimeoutError' ? 'timed out' : 'was unreachable';
    throw new MarketError('upstream', `${provider} ${reason}`);
  }
  if (response.status === 429 || response.status === 418) {
    const retry = Number(response.headers.get('retry-after')) || 60;
    throw new MarketError('rate_limited', `${provider} rate limit reached`, retry);
  }
  if (response.status === 451) {
    throw new MarketError('forbidden', `${provider} is not available from this server's region`);
  }
  if (response.status === 401 || response.status === 403) {
    throw new MarketError('forbidden', `${provider} rejected the credentials or the instrument is not on your plan`);
  }
  if (!response.ok) {
    throw new MarketError('upstream', `${provider} returned HTTP ${response.status}`);
  }
  try {
    return (await response.json()) as T;
  } catch {
    throw new MarketError('upstream', `${provider} returned an unreadable response`);
  }
}
