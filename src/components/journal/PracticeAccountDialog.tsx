'use client';

import { useState } from 'react';
import { sessionProfit } from '@/lib/replay/sessions';
import { practiceProfit } from '@/lib/trading/practice';
import { activeSession, useReplay } from '@/store/replay';
import { useWorkspace } from '@/store/workspace';
import { Dialog } from '@/components/ui/Dialog';
import { Row } from '@/components/ui/Fields';

export const money = (v: number) => v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Capital, balance and reset of the practice account used in bar replay. */
export function PracticeAccountDialog({ onClose }: { onClose: () => void }) {
  const practice = useWorkspace((s) => s.practice);
  const journal = useWorkspace((s) => s.journal);
  // Each replay session has its own account; outside one, the shared account is shown.
  const session = useWorkspace((s) => s.replaySessions.find((x) => x.id === useReplay.getState().sessionId)) ?? activeSession();
  const startCapital = session?.capital ?? practice.capital;
  const [capital, setCapital] = useState(String(startCapital));
  const [error, setError] = useState('');
  const profit = session ? sessionProfit(journal, session) : practiceProfit(journal, practice.epoch);
  const trades = session
    ? journal.filter((e) => e.session === session.id && e.exit !== null && (e.recordedAt ?? 0) >= session.since).length
    : journal.filter((e) => e.source === 'replay' && e.session === undefined && (e.epoch ?? 0) === practice.epoch && e.exit !== null).length;

  const reset = () => {
    const value = Number(capital);
    if (!(value > 0) || value > 1_000_000_000) return setError('Enter a starting capital above zero.');
    const warning = trades ? `Reset the practice account to ${money(value)}? Its ${trades} closed trade${trades === 1 ? '' : 's'} stay in the journal but no longer count.` : null;
    if (warning && !window.confirm(warning)) return;
    useReplay.getState().resetAccount(value);
    onClose();
  };

  return (
    <Dialog title="Practice account" onClose={onClose} width="max-w-md">
      <form onSubmit={(e) => { e.preventDefault(); reset(); }}>
        <div className="flex flex-col gap-1 p-4">
          <Row label="Balance"><span className="font-semibold" data-testid="practice-balance">{money(startCapital + profit)}</span></Row>
          <Row label="Closed profit"><span className={profit >= 0 ? 'text-up' : 'text-down'}>{profit >= 0 ? '+' : '−'}{money(Math.abs(profit))}</span></Row>
          <Row label="Closed trades"><span>{trades}</span></Row>
          <Row label="Starting capital">
            <input data-autofocus className="field !h-8 !w-44" inputMode="decimal" aria-label="Starting capital" value={capital}
              onChange={(e) => { setCapital(e.target.value); setError(''); }} />
          </Row>
          <p className="text-[11px] text-mute">
            A practice account only exists in Bar replay and needs no broker. Profit is price move × size in each market’s quote
            currency, before costs, and is not converted between currencies. Going back in the replay undoes the profit and
            loss made after that moment.
          </p>
          {error && <p role="alert" className="text-down">{error}</p>}
        </div>
        <footer className="flex justify-end gap-2 border-t border-line p-3">
          <button type="button" className="btn" onClick={onClose}>Close</button>
          <button type="submit" className="btn btn-primary">Reset account</button>
        </footer>
      </form>
    </Dialog>
  );
}
