import 'server-only';
import { MarketError, type MarketErrorCode } from '../types';
import { RateLimiter } from './http';

const STATUS: Record<MarketErrorCode, number> = {
  bad_request: 400,
  forbidden: 403,
  unsupported: 422,
  no_data: 404,
  rate_limited: 429,
  upstream: 502,
  not_configured: 503,
};

/**
 * The caller's address. Only a header the hosting platform sets itself can be trusted:
 * Fly's edge overwrites `Fly-Client-IP`. Otherwise the last `X-Forwarded-For` entry is
 * the one our own proxy added; the first is whatever the caller wrote, so it is never used.
 */
export function clientAddress(request: Request): string {
  const platform = request.headers.get('fly-client-ip')?.trim();
  if (platform) return platform;
  const chain = request.headers.get('x-forwarded-for')?.split(',').map((part) => part.trim()).filter(Boolean);
  return chain?.length ? chain[chain.length - 1] : 'local';
}

/** Token buckets by key. When full, the least recently added key makes room, so the table never resets for everyone. */
export class LimiterTable {
  private table = new Map<string, RateLimiter>();

  constructor(private size: number, private capacity: number, private refillPerSecond: number) {}

  /** Takes one token for the key, or returns the seconds to wait. */
  take(key: string): number {
    let limiter = this.table.get(key);
    if (!limiter) {
      if (this.table.size >= this.size) this.table.delete(this.table.keys().next().value as string);
      limiter = new RateLimiter(this.capacity, this.refillPerSecond);
      this.table.set(key, limiter);
    }
    return limiter.take();
  }
}

const clients = new LimiterTable(5000, 120, 4);

/** Per-client request limit, keyed by the trusted client address. */
export function limitClient(request: Request) {
  const wait = clients.take(clientAddress(request));
  if (wait) throw new MarketError('rate_limited', 'Too many requests', wait);
}

export function errorResponse(error: unknown): Response {
  if (error instanceof MarketError) {
    return Response.json(
      { error: { code: error.code, message: error.message, retryAfter: error.retryAfter } },
      {
        status: STATUS[error.code],
        headers: error.retryAfter ? { 'Retry-After': String(error.retryAfter) } : undefined,
      },
    );
  }
  console.error('[market-api]', error);
  return Response.json(
    { error: { code: 'upstream', message: 'Unexpected server error' } },
    { status: 500 },
  );
}
