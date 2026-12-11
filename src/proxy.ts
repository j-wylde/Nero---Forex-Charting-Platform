import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { SUPABASE_ANON_KEY, SUPABASE_URL, supabaseConfigured } from '@/lib/supabase/config';

async function digest(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
}

/** Optional single-password gate that keeps a personal deployment private. */
async function passwordAccepted(request: NextRequest, password: string): Promise<boolean> {
  const header = request.headers.get('authorization') ?? '';
  if (!header.startsWith('Basic ')) return false;
  let given = '';
  try {
    const decoded = atob(header.slice(6));
    given = decoded.slice(decoded.indexOf(':') + 1);
  } catch {
    return false;
  }
  const [a, b] = await Promise.all([digest(given), digest(password)]);
  // Constant-time comparison of equal-length digests.
  return a.reduce((diff, byte, i) => diff | (byte ^ b[i]), 0) === 0;
}

/** Wrong passwords tolerated from one address in a window before it is turned away for the rest of it. */
const MAX_FAILURES = 10;
const FAILURE_WINDOW_MS = 15 * 60_000;
const failures = new Map<string, { count: number; since: number }>();

/** The caller's address from a header the platform sets itself, else the last (proxy-added) forwarded entry. */
function callerAddress(request: NextRequest): string {
  const platform = request.headers.get('fly-client-ip')?.trim();
  if (platform) return platform;
  const chain = request.headers.get('x-forwarded-for')?.split(',').map((part) => part.trim()).filter(Boolean);
  return chain?.length ? chain[chain.length - 1] : 'local';
}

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
    if (failures.size >= 5000) failures.delete(failures.keys().next().value as string);
    failures.set(address, { count: 1, since: now });
  }
}

/**
 * The MetaTrader Expert Advisor cannot answer a browser login. Its routes check a
 * long secret token themselves (see lib/market/server/bridgeHub.ts) and serve
 * no market data, only accept it, so they sit outside the site password.
 */
const BRIDGE_PREFIX = '/api/bridge/';

export async function proxy(request: NextRequest) {
  const password = process.env.SITE_ACCESS_PASSWORD;
  if (request.nextUrl.pathname.startsWith(BRIDGE_PREFIX)) return NextResponse.next({ request });
  if (password) {
    const address = callerAddress(request);
    const now = Date.now();
    if (lockedOut(address, now)) {
      return new NextResponse('Too many wrong passwords. Try again later.', { status: 429, headers: { 'Retry-After': String(FAILURE_WINDOW_MS / 1000) } });
    }
    if (!(await passwordAccepted(request, password))) {
      // A browser's first visit sends no password at all; only a wrong one counts.
      if (request.headers.get('authorization')) recordFailure(address, now);
      return new NextResponse('Authentication required', {
        status: 401,
        headers: { 'WWW-Authenticate': 'Basic realm="ChartingPips", charset="UTF-8"' },
      });
    }
  }

  let response = NextResponse.next({ request });
  if (!supabaseConfigured || request.nextUrl.pathname.startsWith('/api/market')) return response;

  const supabase = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
      },
    },
  });
  // Refreshes an expiring session. A failure must not take the charts offline.
  await supabase.auth.getUser().catch(() => undefined);
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg).*)'],
};
