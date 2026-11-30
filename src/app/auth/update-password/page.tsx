'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { AuthShell, SetupNotice } from '@/components/auth/AuthShell';
import { getSupabase } from '@/lib/supabase/client';

export default function UpdatePasswordPage() {
  const router = useRouter();
  const client = getSupabase();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!client) return <AuthShell title="Accounts"><SetupNotice /></AuthShell>;

  return (
    <AuthShell title="Choose a new password">
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault();
        if (password !== confirm) return setError('The passwords do not match.');
        setBusy(true);
        const { error: failure } = await client.auth.updateUser({ password });
        setBusy(false);
        if (failure) setError(failure.message);
        else router.push('/');
      }}>
        <label className="block">New password
          <input type="password" required minLength={8} autoComplete="new-password" className="field mt-1 !h-9" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label className="block">Repeat password
          <input type="password" required minLength={8} autoComplete="new-password" className="field mt-1 !h-9" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </label>
        {error && <p role="alert" className="text-down">{error}</p>}
        <button type="submit" className="btn btn-primary !h-9 w-full" disabled={busy}>Update password</button>
      </form>
    </AuthShell>
  );
}
