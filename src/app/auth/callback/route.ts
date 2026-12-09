import { NextResponse, type NextRequest } from 'next/server';
import { safeNextPath } from '@/lib/supabase/config';
import { publicOrigin } from '@/lib/supabase/origin';
import { getServerSupabase } from '@/lib/supabase/server';

const OTP_TYPES = ['signup', 'recovery', 'email', 'email_change', 'invite', 'magiclink'] as const;

/** Completes email confirmation, password recovery and OAuth sign-in. */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const origin = publicOrigin(request.headers, url.origin);
  const next = safeNextPath(url.searchParams.get('next'));
  const client = await getServerSupabase();
  if (client) {
    const code = url.searchParams.get('code');
    const tokenHash = url.searchParams.get('token_hash');
    const type = OTP_TYPES.find((t) => t === url.searchParams.get('type'));
    const result = code
      ? await client.auth.exchangeCodeForSession(code)
      : tokenHash && type
        ? await client.auth.verifyOtp({ token_hash: tokenHash, type })
        : null;
    if (result && !result.error) return NextResponse.redirect(new URL(next, origin));
  }
  return NextResponse.redirect(new URL('/login?error=link', origin));
}
