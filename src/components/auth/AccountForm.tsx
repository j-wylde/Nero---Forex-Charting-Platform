'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabase/client';
import { AuthShell, SetupNotice } from './AuthShell';

interface Profile {
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
  plan_id: string;
}

const AVATAR_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

export function AccountForm() {
  const client = getSupabase();
  const [userId, setUserId] = useState<string | null>();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!client) return;
    void (async () => {
      const { data } = await client.auth.getUser();
      setUserId(data.user?.id ?? null);
      if (!data.user) return;
      const result = await client.from('profiles').select('display_name, username, avatar_url, plan_id').eq('id', data.user.id).single();
      if (result.error) setMessage({ ok: false, text: result.error.message });
      else setProfile(result.data);
    })();
  }, [client]);

  if (!client) return <AuthShell title="Account"><SetupNotice /></AuthShell>;
  if (userId === null) {
    return <AuthShell title="Account"><p className="mb-3 text-mute">Sign in to manage your account.</p><Link className="btn btn-primary w-full" href="/login">Sign in</Link></AuthShell>;
  }
  if (!profile) {
    return <AuthShell title="Account"><p role="status" className="text-mute">{message?.text ?? 'Loading…'}</p></AuthShell>;
  }

  const save = async (patch: Partial<Profile>) => {
    setBusy(true);
    const { error } = await client.from('profiles').update(patch).eq('id', userId!);
    setBusy(false);
    setMessage(error
      ? { ok: false, text: error.code === '23505' ? 'That username is taken.' : error.message }
      : { ok: true, text: 'Saved' });
    if (!error) setProfile((p) => ({ ...p!, ...patch }));
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    const extension = AVATAR_TYPES[file.type];
    if (!extension || file.size > 2 * 1024 * 1024) return setMessage({ ok: false, text: 'Use a PNG, JPEG or WebP under 2 MB.' });
    setBusy(true);
    const path = `${userId}/avatar.${extension}`;
    const { error } = await client.storage.from('avatars').upload(path, file, { upsert: true, contentType: file.type });
    setBusy(false);
    if (error) return setMessage({ ok: false, text: error.message });
    const url = client.storage.from('avatars').getPublicUrl(path).data.publicUrl;
    await save({ avatar_url: `${url}?v=${Date.now()}` });
  };

  return (
    <AuthShell title="Account">
      <form className="space-y-3" onSubmit={(e) => {
        e.preventDefault();
        void save({ display_name: profile.display_name?.trim() || null, username: profile.username?.trim() || null });
      }}>
        <div className="flex items-center gap-3">
          {profile.avatar_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={profile.avatar_url} alt="Your profile picture" width={56} height={56} className="size-14 rounded-full object-cover" />
          ) : <span className="size-14 rounded-full bg-hover" />}
          <label className="btn cursor-pointer">Change picture
            <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => void upload(e.target.files?.[0])} />
          </label>
        </div>
        <label className="block">Display name
          <input className="field mt-1 !h-9" maxLength={60} value={profile.display_name ?? ''} onChange={(e) => setProfile({ ...profile, display_name: e.target.value })} />
        </label>
        <label className="block">Username
          <input className="field mt-1 !h-9" pattern="[A-Za-z0-9_]{3,24}" title="3–24 letters, numbers or underscores" value={profile.username ?? ''} onChange={(e) => setProfile({ ...profile, username: e.target.value })} />
        </label>
        <p className="text-mute">Plan: <span className="capitalize text-ink">{profile.plan_id}</span></p>
        {message && <p role="status" className={message.ok ? 'text-up' : 'text-down'}>{message.text}</p>}
        <button type="submit" className="btn btn-primary !h-9 w-full" disabled={busy}>Save changes</button>
        <Link href="/auth/update-password" className="btn !h-9 w-full">Change password</Link>
      </form>
    </AuthShell>
  );
}
