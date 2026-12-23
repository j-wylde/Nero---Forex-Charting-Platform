import 'server-only';
import { supabaseConfigured } from '@/lib/supabase/config';
import { getServerSupabase } from '@/lib/supabase/server';
import { MarketError } from '../types';

/** Who is asking the server to send an alert, and which email addresses they may send to. */
export interface AlertSender {
  /** Stable key for limits. */
  id: string;
  /** Lower-case addresses this sender may email. Empty when email is not allowed. */
  emails: string[];
}

/**
 * Email and webhooks go out from our server and our sender address, so an anonymous caller
 * could use them to spam or to probe the network. With accounts, only a signed-in user may
 * send, and email goes only to the confirmed address on that account. Without accounts
 * (a personal deployment behind the site password), email goes only to the addresses the
 * owner lists in ALERT_EMAIL_ALLOWED.
 */
export async function alertSender(purpose = 'send alerts by email or webhook'): Promise<AlertSender> {
  if (supabaseConfigured) {
    const client = await getServerSupabase();
    const { data } = (await client?.auth.getUser().catch(() => ({ data: { user: null } }))) ?? { data: { user: null } };
    const user = data.user;
    if (!user) throw new MarketError('forbidden', `Sign in to ${purpose}`);
    const confirmed = user.email && user.email_confirmed_at ? [user.email.toLowerCase()] : [];
    return { id: user.id, emails: confirmed };
  }
  const allowed = (process.env.ALERT_EMAIL_ALLOWED ?? '').split(',').map((a) => a.trim().toLowerCase()).filter(Boolean);
  return { id: 'site', emails: allowed };
}
