'use client';

import { useState } from 'react';
import { formatTime } from '@/chart/format';
import { AnalyticsDialog } from '@/components/analytics/AnalyticsDialog';
import { money } from '@/components/journal/PracticeAccountDialog';
import { Dialog } from '@/components/ui/Dialog';
import { sessionProfit } from '@/lib/replay/sessions';
import { tickerOf } from '@/lib/market/symbols';
import { timeframeLabel } from '@/lib/market/timeframes';
import { useReplay } from '@/store/replay';
import { useWorkspace } from '@/store/workspace';

/** Every saved replay session: resume it, rename it, open its breakdown, or delete it with its trades. */
export function SessionsDialog({ onClose }: { onClose: () => void }) {
  const sessions = useWorkspace((s) => s.replaySessions);
  const journal = useWorkspace((s) => s.journal);
  const timezone = useWorkspace((s) => s.chart.settings.timezone);
  const [analytics, setAnalytics] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);

  const remove = (id: string, title: string, trades: number) => {
    const text = `Delete the session "${title}"${trades ? ` and its ${trades} trade${trades === 1 ? '' : 's'}` : ''}? This cannot be undone.`;
    if (!window.confirm(text)) return;
    if (useReplay.getState().sessionId === id) useReplay.getState().exit();
    useWorkspace.getState().deleteReplaySession(id);
  };

  return (
    <Dialog title={`Replay sessions (${sessions.length})`} onClose={onClose} width="max-w-4xl">
      <div className="max-h-[70vh] overflow-auto p-3">
        {sessions.length === 0 ? (
          <p className="p-6 text-center text-mute">No saved sessions yet. A session is created when you start a replay and is saved as you go.</p>
        ) : (
          <table className="w-full text-[12px]">
            <thead className="text-left text-mute"><tr><th className="p-1.5">Title</th><th className="p-1.5">Market</th><th className="p-1.5">Left at</th><th className="p-1.5 text-right">Trades</th><th className="p-1.5 text-right">P/L</th><th className="p-1.5" /></tr></thead>
            <tbody>
              {sessions.map((s) => {
                const count = journal.filter((e) => e.session === s.id).length;
                const profit = sessionProfit(journal, s);
                const active = useReplay.getState().sessionId === s.id;
                return (
                  <tr key={s.id} className="border-t border-line">
                    <td className="p-1.5">
                      {renaming?.id === s.id ? (
                        <form onSubmit={(e) => { e.preventDefault(); useWorkspace.getState().renameReplaySession(s.id, renaming.title); setRenaming(null); }}>
                          <input data-autofocus aria-label="Session title" className="field !h-7" maxLength={80} value={renaming.title} onChange={(e) => setRenaming({ id: s.id, title: e.target.value })} onBlur={() => setRenaming(null)} />
                        </form>
                      ) : <span className="font-medium">{s.title}{active && <span className="ml-1.5 text-[10px] text-accent">open</span>}</span>}
                    </td>
                    <td className="p-1.5">{tickerOf(s.symbol)} {timeframeLabel(s.timeframe)}</td>
                    <td className="p-1.5 text-mute">{formatTime(s.now, timezone, false)}</td>
                    <td className="p-1.5 text-right">{count}{s.position ? ' + 1 open' : ''}</td>
                    <td className={`p-1.5 text-right ${profit >= 0 ? 'text-up' : 'text-down'}`}>{profit >= 0 ? '+' : '−'}{money(Math.abs(profit))}</td>
                    <td className="whitespace-nowrap p-1.5 text-right">
                      <button type="button" className="btn btn-primary mr-1" disabled={active} onClick={() => { if (useReplay.getState().resume(s.id)) onClose(); }}>Resume</button>
                      <button type="button" className="btn mr-1" onClick={() => setAnalytics(s.id)}>Analytics</button>
                      <button type="button" className="btn mr-1" onMouseDown={(e) => e.preventDefault()} onClick={() => setRenaming({ id: s.id, title: s.title })}>Rename</button>
                      <button type="button" className="btn !text-down" onClick={() => remove(s.id, s.title, count)}>Delete</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {analytics && <AnalyticsDialog sessionId={analytics} onClose={() => setAnalytics(null)} />}
    </Dialog>
  );
}
