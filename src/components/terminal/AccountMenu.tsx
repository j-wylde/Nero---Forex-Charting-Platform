'use client';

import { CircleUserRound } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { download } from '@/lib/export';
import { mergeScripts, parseBackup, scriptsBackup, workspaceBackup } from '@/lib/persistence/backup';
import { pickPersisted, useWorkspace } from '@/store/workspace';
import { getSupabase } from '@/lib/supabase/client';
import { useRuntime } from '@/store/runtime';
import { IconButton } from '@/components/ui/IconButton';
import { Menu } from '@/components/ui/Menu';

const SYNC_TEXT = { loading: 'Loading your saved data…', saved: 'All changes saved to your account', saving: 'Saving…', error: 'Sync problem' };

export function AccountMenu() {
  const user = useRuntime((s) => s.user);
  const sync = useRuntime((s) => s.sync);
  const client = getSupabase();

  const input = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState('');
  const stamp = () => new Date().toISOString().slice(0, 10);

  const exportWorkspace = () => {
    download(new Blob([workspaceBackup(pickPersisted(useWorkspace.getState()))], { type: 'application/json' }), `forexcharts-workspace-${stamp()}.json`);
    setNote('Workspace file saved to your downloads.');
  };
  const exportScripts = () => {
    const { scripts } = useWorkspace.getState();
    if (!scripts.length) return setNote('You have no saved scripts to export.');
    download(new Blob([scriptsBackup(scripts)], { type: 'application/json' }), `forexcharts-scripts-${stamp()}.json`);
    setNote(`${scripts.length} script${scripts.length === 1 ? '' : 's'} saved to your downloads.`);
  };
  const importFile = async (file: File) => {
    const parsed = parseBackup(await file.text());
    if ('error' in parsed) return setNote(parsed.error);
    if (parsed.kind === 'scripts') {
      const { scripts, added, skipped } = mergeScripts(useWorkspace.getState().scripts, parsed.scripts);
      useWorkspace.setState({ scripts });
      return setNote(`Imported ${added} script${added === 1 ? '' : 's'}${skipped ? `, skipped ${skipped} already saved or over the limit` : ''}.`);
    }
    if (!window.confirm('Replace your whole workspace (watchlists, layouts, drawings, scripts, alerts, journal) with the contents of this file?')) return;
    useWorkspace.setState({ ...parsed.state, ownerId: user?.id ?? null, past: [], future: [], selectedDrawing: null, tool: null });
    setNote('Workspace imported.');
  };

  const signOut = async () => {
    await useRuntime.getState().flush?.();
    await client?.auth.signOut();
  };

  return (
    <>
    <input ref={input} type="file" accept="application/json,.json" className="hidden" aria-label="Import a workspace or scripts file"
      onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void importFile(file); }} />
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
          <div className="space-y-1 border-t border-line pt-2">
            <p className="font-medium">Backup</p>
            <button type="button" className="btn w-full" onClick={exportWorkspace}>Export workspace</button>
            <button type="button" className="btn w-full" onClick={exportScripts}>Export scripts only</button>
            <button type="button" className="btn w-full" onClick={() => input.current?.click()}>Import workspace or scripts</button>
            {note && <p role="status" className="text-mute">{note}</p>}
          </div>
          <Link href="/about" className="block text-center text-[11px] text-mute underline">About and licences</Link>
        </div>
      )}
    </Menu>
    </>
  );
}
