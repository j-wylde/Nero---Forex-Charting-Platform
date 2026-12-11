'use client';

import { Download, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { formatPrice } from '@/chart/format';
import { download } from '@/lib/export';
import { journalStats, journalToCsv, rMultiple, tradeMove, tradeProfit, type JournalEntry } from '@/lib/journal';
import { findSymbol, tickerOf } from '@/lib/market/symbols';
import { uid } from '@/lib/uid';
import { activePane } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';
import { IconButton } from '@/components/ui/IconButton';
import { practiceProfit } from '@/lib/trading/practice';
import { JournalDialog } from './JournalDialog';
import { money, PracticeAccountDialog } from './PracticeAccountDialog';

/** A new entry for the selected market at its current price. */
function blank(): JournalEntry {
  const { symbol } = useWorkspace.getState().chart;
  const price = activePane().legend.candle?.close ?? 0;
  return {
    id: uid(), symbol, side: 'long', openedAt: Math.floor(Date.now() / 1000), closedAt: null,
    entry: Number(price.toFixed(findSymbol(symbol)!.precision)), stop: null, target: null, exit: null,
    size: 1, setup: '', notes: '', source: 'manual',
  };
}

export function JournalPanel() {
  const entries = useWorkspace((s) => s.journal);
  const practice = useWorkspace((s) => s.practice);
  const [editing, setEditing] = useState<JournalEntry | null>(null);
  const [account, setAccount] = useState(false);
  const stats = journalStats(entries);
  const sorted = [...entries].sort((a, b) => b.openedAt - a.openedAt);
  const number = (v: number | null, suffix = '') => (v === null ? '—' : `${v.toFixed(2)}${suffix}`);
  const date = (t: number) => new Date(t * 1000).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: '2-digit' });
  const stamp = (t: number) => `${date(t)} ${new Date(t * 1000).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}`;
  const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${money(Math.abs(v))}`;
  const summary: Array<[string, string, string?]> = [
    ['Closed', String(stats.trades)], ['Open', String(stats.open)], ['Win rate', number(stats.winRate, '%')],
    ['Net P/L', signed(stats.netProfit), stats.netProfit > 0 ? 'text-up' : stats.netProfit < 0 ? 'text-down' : undefined],
    ['Gross profit', money(stats.grossProfit), 'text-up'], ['Gross loss', stats.grossLoss ? `−${money(stats.grossLoss)}` : money(0), stats.grossLoss ? 'text-down' : undefined],
    ['Total R', number(stats.totalR)], ['Average R', number(stats.averageR)], ['Profit factor (R)', number(stats.profitFactorR)],
  ];

  return (
    <div className="space-y-2 p-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
        <button type="button" className="btn btn-primary !h-7" onClick={() => setEditing(blank())}><Plus size={13} /> Add trade</button>
        {summary.map(([label, value, tone]) => (
          <span key={label}><span className="text-mute">{label} </span><span className={`font-semibold ${tone ?? ''}`}>{value}</span></span>
        ))}
        <button type="button" className="btn !h-7" data-tip="Balance of the practice account used in Bar replay; reset it here"
          onClick={() => setAccount(true)}>
          Practice balance <span className="font-semibold">{money(practice.capital + practiceProfit(entries, practice.epoch))}</span>
        </button>
        <button type="button" className="btn ml-auto !h-7" disabled={!entries.length}
          onClick={() => download(new Blob([journalToCsv(sorted)], { type: 'text/csv' }), 'trading-journal.csv')}>
          <Download size={13} /> CSV
        </button>
      </div>
      {!entries.length ? (
        <p className="text-mute">No trades yet. Add one here, or close a practice trade in Bar replay and it is saved automatically.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[62rem] text-left text-xs">
            <thead className="text-mute">
              <tr>{['Opened', 'Closed', 'Market', 'Side', 'Size', 'Entry', 'Stop', 'Target', 'Exit', 'Profit / loss', 'R', 'Setup', ''].map((h) => <th key={h} className="px-1.5 py-1 font-medium">{h}</th>)}</tr>
            </thead>
            <tbody>
              {sorted.map((e) => {
                const precision = findSymbol(e.symbol)!.precision;
                const price = (v: number | null) => (v === null ? '—' : formatPrice(v, precision));
                const r = rMultiple(e);
                const profit = tradeProfit(e);
                const result = e.exit === null ? 0 : tradeMove(e, e.exit);
                const label = `${tickerOf(e.symbol)} trade of ${date(e.openedAt)}`;
                return (
                  <tr key={e.id} className="border-t border-line/60">
                    <td className="px-1.5 whitespace-nowrap">{stamp(e.openedAt)}</td>
                    <td className="px-1.5 whitespace-nowrap">{e.closedAt === null ? '—' : stamp(e.closedAt)}</td>
                    <td className="px-1.5" title={e.symbol}>{tickerOf(e.symbol)}{e.source === 'replay' && <span className="ml-1 text-mute">(practice)</span>}</td>
                    <td className={`px-1.5 ${e.side === 'long' ? 'text-up' : 'text-down'}`}>{e.side === 'long' ? 'Long' : 'Short'}</td>
                    <td className="px-1.5 tabular-nums">{e.size}</td>
                    <td className="px-1.5">{price(e.entry)}</td>
                    <td className="px-1.5">{price(e.stop)}</td>
                    <td className="px-1.5">{price(e.target)}</td>
                    <td className={`px-1.5 ${result > 0 ? 'text-up' : result < 0 ? 'text-down' : ''}`}>{e.exit === null ? 'Open' : price(e.exit)}</td>
                    <td className={`px-1.5 tabular-nums ${profit === null ? '' : profit > 0 ? 'text-up' : profit < 0 ? 'text-down' : ''}`}>
                      {profit === null ? '—' : signed(profit)}
                    </td>
                    <td className={`px-1.5 ${r === null ? '' : r >= 0 ? 'text-up' : 'text-down'}`}>{number(r)}</td>
                    <td className="max-w-64 truncate px-1.5" title={e.notes || undefined}>{e.setup}</td>
                    <td className="flex justify-end">
                      <IconButton label={`Edit ${label}`} onClick={() => setEditing(e)}><Pencil size={13} /></IconButton>
                      <IconButton label={`Delete ${label}`} onClick={() => window.confirm('Delete this journal entry?') && useWorkspace.getState().removeJournal(e.id)}><Trash2 size={13} /></IconButton>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {account && <PracticeAccountDialog onClose={() => setAccount(false)} />}
      {editing && <JournalDialog key={editing.id} entry={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
