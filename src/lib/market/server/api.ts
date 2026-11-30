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

const clients = new Map<string, RateLimiter>();

/**
 * Per-client request limit. The client address comes from proxy headers, so it
 * is only trustworthy behind a platform that sets them.
 */
export function limitClient(request: Request) {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
  let limiter = clients.get(ip);
  if (!limiter) {
    if (clients.size > 2000) clients.clear();
    clients.set(ip, (limiter = new RateLimiter(120, 4)));
  }
  const wait = limiter.take();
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
