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

export async function proxy(request: NextRequest) {
  const password = process.env.SITE_ACCESS_PASSWORD;
  if (password && !(await passwordAccepted(request, password))) {
    return new NextResponse('Authentication required', {
      status: 401,
      headers: { 'WWW-Authenticate': 'Basic realm="ChartingPips", charset="UTF-8"' },
    });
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
