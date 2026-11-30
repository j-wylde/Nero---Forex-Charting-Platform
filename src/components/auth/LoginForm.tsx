'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { getSupabase } from '@/lib/supabase/client';
import { googleAuthEnabled } from '@/lib/supabase/config';
import { AuthShell, SetupNotice } from './AuthShell';

type Mode = 'signin' | 'signup' | 'reset';

const TITLES: Record<Mode, string> = { signin: 'Sign in', signup: 'Create your account', reset: 'Reset your password' };

export function LoginForm({ initialError }: { initialError?: string }) {
  const router = useRouter();
  const client = getSupabase();
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError ?? '');
  const [message, setMessage] = useState('');

  if (!client) return <AuthShell title="Accounts"><SetupNotice /></AuthShell>;

  const redirect = (next: string) => `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (mode === 'signin') {
        const { error: failure } = await client.auth.signInWithPassword({ email, password });
        if (failure) throw failure;
        router.push('/');
      } else if (mode === 'signup') {
        const { data, error: failure } = await client.auth.signUp({ email, password, options: { emailRedirectTo: redirect('/') } });
        if (failure) throw failure;
        if (data.session) router.push('/');
        else setMessage('Check your email and open the confirmation link to finish signing up.');
      } else {
        const { error: failure } = await client.auth.resetPasswordForEmail(email, { redirectTo: redirect('/auth/update-password') });
        if (failure) throw failure;
        setMessage('If an account exists for that address, a reset link is on its way.');
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  const google = async () => {
    const { error: failure } = await client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: redirect('/') } });
    if (failure) setError(failure.message);
  };

  const link = (target: Mode, label: string) => (
    <button type="button" className="text-accent hover:underline" onClick={() => { setMode(target); setError(''); setMessage(''); }}>{label}</button>
  );

  return (
    <AuthShell title={TITLES[mode]}>
      <form onSubmit={submit} className="space-y-3">
        <label className="block">Email
          <input type="email" required autoComplete="email" className="field mt-1 !h-9" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        {mode !== 'reset' && (
          <label className="block">Password
            <input type="password" required minLength={8} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              className="field mt-1 !h-9" value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
        )}
        {error && <p role="alert" className="text-down">{error}</p>}
        {message && <p role="status" className="text-up">{message}</p>}
        <button type="submit" className="btn btn-primary !h-9 w-full" disabled={busy}>
          {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Send reset link'}
        </button>
      </form>
      {googleAuthEnabled && mode !== 'reset' && (
        <button type="button" className="btn mt-2 !h-9 w-full" onClick={google}>Continue with Google</button>
      )}
      <div className="mt-3 flex justify-between">
        {mode === 'signin' ? <>{link('signup', 'Create account')}{link('reset', 'Forgot password?')}</> : link('signin', 'I already have an account')}
      </div>
    </AuthShell>
  );
}
