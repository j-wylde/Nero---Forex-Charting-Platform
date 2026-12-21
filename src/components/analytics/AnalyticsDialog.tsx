'use client';

import { useMemo } from 'react';
import { Dialog } from '@/components/ui/Dialog';
import { sessionTrades } from '@/lib/replay/sessions';
import { useWorkspace } from '@/store/workspace';
import { SessionAnalytics } from './SessionAnalytics';

/** The full breakdown of one replay session, in a wide dialog. */
export function AnalyticsDialog({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const session = useWorkspace((s) => s.replaySessions.find((x) => x.id === sessionId));
  const journal = useWorkspace((s) => s.journal);
  const timeZone = useWorkspace((s) => s.chart.settings.timezone);
  const entries = useMemo(() => sessionTrades(journal, sessionId).filter((e) => e.recordedAt === undefined || e.recordedAt >= (session?.since ?? 0)), [journal, sessionId, session?.since]);
  return (
    <Dialog title={`Session breakdown: ${session?.title ?? 'deleted session'}`} onClose={onClose} width="max-w-6xl">
      <div className="max-h-[78vh] overflow-y-auto p-4">
        {session
          ? <SessionAnalytics entries={entries} capital={session.capital} missed={session.missed} timeZone={timeZone === 'local' ? Intl.DateTimeFormat().resolvedOptions().timeZone : timeZone} />
          : <p className="text-mute">This session no longer exists.</p>}
      </div>
    </Dialog>
  );
}
