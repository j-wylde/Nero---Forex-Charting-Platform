import 'server-only';
import { MarketError } from '../types';
import { clientAddress, LimiterTable } from './api';
import { bridgeConfigured, tokenMatches } from './bridgeHub';

/** One terminal syncs a few times a second; this leaves room for several on one address. */
const calls = new LimiterTable(2000, 60, 12);

/** Wrong tokens tolerated from one address in a window before it is turned away for the rest of it. */
const MAX_FAILURES = 20;
const FAILURE_WINDOW_MS = 15 * 60_000;
const failures = new Map<string, { count: number; since: number }>();

function lockedOut(address: string, now: number): boolean {
  const entry = failures.get(address);
  if (!entry) return false;
  if (now - entry.since > FAILURE_WINDOW_MS) {
    failures.delete(address);
    return false;
  }
  return entry.count >= MAX_FAILURES;
}

function recordFailure(address: string, now: number) {
  const entry = failures.get(address);
  if (entry && now - entry.since <= FAILURE_WINDOW_MS) entry.count += 1;
  else {
    // Make room by dropping the oldest address, never by forgetting everyone.
    if (failures.size >= 2000) failures.delete(failures.keys().next().value as string);
    failures.set(address, { count: 1, since: now });
  }
}

/** Reads a body, refusing one longer than `max` bytes before it has all been held in memory. */
async function boundedText(request: Request, max: number): Promise<string> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > max) throw new MarketError('bad_request', 'The request is too large');
  const reader = request.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      void reader.cancel().catch(() => undefined);
      throw new MarketError('bad_request', 'The request is too large');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * Checks that a request comes from the user's own terminal, then reads its body.
 * These routes only accept data, so a wrong token gets nothing back but a refusal.
 */
export async function readBridgeRequest(request: Request, maxBytes: number): Promise<string> {
  if (!bridgeConfigured()) throw new MarketError('not_configured', 'The MetaTrader bridge is not set up on this server');
  const address = clientAddress(request);
  const now = Date.now();
  if (lockedOut(address, now)) throw new MarketError('rate_limited', 'Too many wrong tokens. Try again later', FAILURE_WINDOW_MS / 1000);
  const wait = calls.take(address);
  if (wait) throw new MarketError('rate_limited', 'Too many requests', wait);
  if (!tokenMatches(request.headers.get('x-bridge-token'))) {
    recordFailure(address, now);
    throw new MarketError('forbidden', 'The bridge token is wrong');
  }
  return boundedText(request, maxBytes);
}

/** Forgets earlier failures. Used by tests. */
export function resetBridgeAccess() {
  failures.clear();
}
