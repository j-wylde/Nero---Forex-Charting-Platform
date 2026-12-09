'use client';

import { useEffect } from 'react';
import { startSync } from '@/lib/persistence/sync';
import { supabaseRepository } from '@/lib/persistence/supabaseRepository';
import { getSupabase } from '@/lib/supabase/client';
import { DEFAULT_LIMITS } from '@/lib/entitlements';
import { keepGuestWorkspace, takeGuestWorkspace } from '@/lib/persistence/guestBackup';
import { safeStorage } from '@/store/storage';
import { useRuntime } from '@/store/runtime';
import { defaultPersisted, useWorkspace } from '@/store/workspace';

/** Follows the auth session and mirrors the workspace for signed-in users. */
export function useCloudSync(ready: boolean) {
  useEffect(() => {
    const client = getSupabase();
    if (!ready || !client) return;
    let current: string | null = null;
    let generation = 0;
    let session: Awaited<ReturnType<typeof startSync>> = null;

    const switchUser = async (user: { id: string; email?: string } | null) => {
      if ((user?.id ?? null) === current) return;
      current = user?.id ?? null;
      const mine = ++generation;
      await session?.stop().catch(() => undefined);
      session = null;
      useRuntime.setState({ user: user ? { id: user.id, email: user.email ?? '' } : null, sync: null, flush: null });
      if (!user) {
        // Signed out: remove the account's data from this browser and bring back the guest
        // workspace that was set aside at sign-in.
        if (useWorkspace.getState().ownerId) {
          const guest = takeGuestWorkspace(safeStorage as Parameters<typeof takeGuestWorkspace>[0]);
          useWorkspace.setState({ ...defaultPersisted(), ...(guest ?? {}), limits: DEFAULT_LIMITS, past: [], future: [], selectedDrawing: null, tool: null });
        }
        return;
      }
      keepGuestWorkspace(safeStorage as Parameters<typeof keepGuestWorkspace>[0], useWorkspace.getState());
      const started = await startSync(useWorkspace, supabaseRepository(client, user.id), user.id, (status, message) => {
        if (mine === generation) useRuntime.setState({ sync: { status, message } });
      });
      if (mine === generation) {
        session = started;
        useRuntime.setState({ flush: started?.flush ?? null });
      }
      else await started?.stop();
    };

    const { data } = client.auth.onAuthStateChange((_event, auth) => {
      // Deferred: calling Supabase inside this callback can deadlock the client.
      setTimeout(() => void switchUser(auth?.user ?? null), 0);
    });
    const flush = () => document.visibilityState === 'hidden' && void session?.flush();
    document.addEventListener('visibilitychange', flush);
    return () => {
      data.subscription.unsubscribe();
      document.removeEventListener('visibilitychange', flush);
      generation += 1;
      void session?.stop();
    };
  }, [ready]);
}
