'use client';

import { CircleUserRound } from 'lucide-react';
import Link from 'next/link';
import { getSupabase } from '@/lib/supabase/client';
import { useRuntime } from '@/store/runtime';
import { IconButton } from '@/components/ui/IconButton';
import { Menu } from '@/components/ui/Menu';

const SYNC_TEXT = { loading: 'Loading your saved data…', saved: 'All changes saved to your account', saving: 'Saving…', error: 'Sync problem' };

export function AccountMenu() {
  const user = useRuntime((s) => s.user);
  const sync = useRuntime((s) => s.sync);
  const client = getSupabase();

  const signOut = async () => {
    await useRuntime.getState().flush?.();
    await client?.auth.signOut();
  };

  return (
    <Menu width={270}
      trigger={(open, toggle) => (
        <IconButton label="Account" active={open} onClick={toggle}>
          <CircleUserRound size={24} strokeWidth={1.5} />
          {sync?.status === 'error' && <span className="size-1.5 rounded-full bg-down" />}
        </IconButton>
      )}>
      {() => (
        <div className="space-y-2 px-3 py-2">
          {!client && (
            <>
              <p className="font-medium">Guest workspace</p>
              <p className="text-mute">Your work is saved in this browser only. Accounts turn on once a Supabase project is configured.</p>
              <Link href="/login" className="btn w-full">How to enable accounts</Link>
            </>
          )}
          {client && !user && (
            <>
              <p className="text-mute">Your work is saved in this browser. Sign in to keep it with your account.</p>
              <Link href="/login" className="btn btn-primary w-full">Sign in or create account</Link>
            </>
          )}
          {user && (
            <>
              <p className="truncate font-medium">{user.email}</p>
              {sync && (
                <p role="status" className={sync.status === 'error' ? 'text-down' : 'text-mute'}>
                  {SYNC_TEXT[sync.status]}{sync.message ? `: ${sync.message}` : ''}
                </p>
              )}
              <Link href="/account" className="btn w-full">Account settings</Link>
              <button type="button" className="btn w-full" onClick={() => void signOut()}>Sign out</button>
            </>
          )}
          <Link href="/about" className="block text-center text-[11px] text-mute underline">About and licences</Link>
        </div>
      )}
    </Menu>
  );
}
