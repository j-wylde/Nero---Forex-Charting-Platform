export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
/** The anon (publishable) key is designed to be public; RLS protects the data. */
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
export const supabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
export const googleAuthEnabled = process.env.NEXT_PUBLIC_ENABLE_GOOGLE_AUTH === 'true';

/** Only same-site paths may be used as redirect targets. */
export function safeNextPath(value: string | null | undefined): string {
  return value && /^\/(?![/\\])[\w\-./?=&%]*$/.test(value) ? value : '/';
}
