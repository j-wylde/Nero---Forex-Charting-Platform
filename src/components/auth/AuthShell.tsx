import Link from 'next/link';
import type { ReactNode } from 'react';

export function AuthShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <div className="w-full max-w-sm rounded-md border border-line bg-panel p-6">
        <p className="mb-4 flex items-center gap-2 font-semibold">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.svg" alt="" width={22} height={22} /> ChartingPips
        </p>
        <h1 className="mb-4 text-xl font-semibold">{title}</h1>
        {children}
        <p className="mt-5 border-t border-line pt-3 text-center">
          <Link href="/" className="text-accent hover:underline">Back to the chart</Link>
        </p>
      </div>
    </main>
  );
}

export function SetupNotice() {
  return (
    <div className="space-y-2 text-mute">
      <p>Accounts are not set up on this installation yet. Charts, drawings and layouts work as a guest and stay in this browser.</p>
      <ol className="list-decimal space-y-1 pl-5">
        <li>Create a project at supabase.com.</li>
        <li>Run <code className="text-ink">supabase/migrations/0001_foundation.sql</code> in its SQL editor.</li>
        <li>Add <code className="text-ink">NEXT_PUBLIC_SUPABASE_URL</code> and <code className="text-ink">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> to <code className="text-ink">.env.local</code>.</li>
        <li>Restart the app.</li>
      </ol>
    </div>
  );
}
