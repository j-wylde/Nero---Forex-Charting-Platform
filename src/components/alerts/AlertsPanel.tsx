'use client';

import { BellPlus, Pause, Pencil, Play, Trash2 } from 'lucide-react';
import { formatPrice } from '@/chart/format';
import { findSymbol, tickerOf } from '@/lib/market/symbols';
import { useState } from 'react';
import { describeAlert } from '@/lib/alerts/describe';
import { draftAlert } from '@/lib/alerts/draft';
import { FREQUENCY_LABELS, type Alert, type AlertStatus } from '@/lib/alerts/model';
import { useRuntime } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';
import { IconButton } from '@/components/ui/IconButton';

const STATUS: Record<AlertStatus, { label: string; tone: string }> = {
  active: { label: 'Active', tone: 'text-up' },
  paused: { label: 'Paused', tone: 'text-mute' },
  triggered: { label: 'Triggered', tone: 'text-accent' },
  expired: { label: 'Expired', tone: 'text-down' },
};

const when = (ms: number) => new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** `stacked` fits the narrow side panel; otherwise list and log sit side by side. */
export function AlertsPanel({ stacked = false }: { stacked?: boolean }) {
  const alerts = useWorkspace((s) => s.alerts);
  const log = useWorkspace((s) => s.alertLog);
  const drawings = useWorkspace((s) => s.drawings);
  const scripts = useWorkspace((s) => s.scripts);
  const [filter, setFilter] = useState<AlertStatus | 'all'>('all');
  const { patchAlert, removeAlert, clearAlertLog, setSymbol, setTimeframe } = useWorkspace.getState();
  const shown = alerts.filter((a) => filter === 'all' || a.status === filter);

  /** A paused or finished alert starts fresh when resumed. */
  const resume = (a: Alert) =>
    patchAlert(a.id, {
      status: 'active', createdAt: Date.now(), lastFiredAt: null, lastFiredBar: null,
      ...(a.expiresAt !== null && a.expiresAt <= Date.now() ? { expiresAt: null } : {}),
    });

  return (
    <div className={`grid content-start gap-4 p-3 ${stacked ? '' : 'lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]'}`}>
      <section aria-label="Alerts">
        <div className="mb-1 flex flex-wrap items-center gap-1">
          <button type="button" className="btn btn-primary !h-7" onClick={() => useRuntime.setState({ alertDraft: draftAlert() })}>
            <BellPlus size={13} /> New alert
          </button>
          {(['all', 'active', 'paused', 'triggered', 'expired'] as const).map((id) => (
            <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}
              className={`rounded px-2 py-1 capitalize ${filter === id ? 'bg-accent-soft text-accent' : 'text-mute'}`}>
              {id} ({id === 'all' ? alerts.length : alerts.filter((a) => a.status === id).length})
            </button>
          ))}
        </div>
        {!shown.length && <p className="py-2 text-mute">{alerts.length ? 'No alerts with this status.' : 'No alerts yet.'}</p>}
        <ul>
          {shown.map((a) => {
            const text = describeAlert(a, { drawings: drawings[a.symbol], scripts });
            return (
              <li key={a.id} className="flex items-center gap-1 border-b border-line/60 py-0.5">
                <button type="button" className="min-w-0 flex-1 px-1 py-0.5 text-left hover:bg-hover" title="Show this market on the chart"
                  onClick={() => { setSymbol(a.symbol); setTimeframe(a.timeframe); }}>
                  <span className="block truncate">{text}</span>
                  <span className="block truncate text-[11px] text-mute">
                    <span className={STATUS[a.status].tone}>{STATUS[a.status].label}</span> · {FREQUENCY_LABELS[a.frequency]}
                    {a.expiresAt !== null && ` · expires ${when(a.expiresAt)}`}
                    {a.lastFiredAt !== null && ` · last fired ${when(a.lastFiredAt)}`}
                  </span>
                </button>
                {a.status === 'active'
                  ? <IconButton label={`Pause ${text}`} onClick={() => patchAlert(a.id, { status: 'paused' })}><Pause size={13} /></IconButton>
                  : <IconButton label={`Resume ${text}`} onClick={() => resume(a)}><Play size={13} /></IconButton>}
                <IconButton label={`Edit ${text}`} onClick={() => useRuntime.setState({ alertDraft: a })}><Pencil size={13} /></IconButton>
                <IconButton label={`Delete ${text}`} onClick={() => removeAlert(a.id)}><Trash2 size={13} /></IconButton>
              </li>
            );
          })}
        </ul>
        <p className="mt-2 text-[11px] text-mute">Alerts work while this app is open in a browser tab. They do not run when it is closed.</p>
      </section>
      <section aria-label="Alert log">
        <div className="mb-1 flex h-7 items-center justify-between">
          <h3 className="font-semibold">Log</h3>
          {log.length > 0 && <button type="button" className="text-mute hover:text-ink" onClick={clearAlertLog}>Clear</button>}
        </div>
        {!log.length && <p className="text-mute">Nothing has triggered yet.</p>}
        <ul>
          {log.map((e) => (
            <li key={e.id} className="border-b border-line/60 py-1">
              <span className="block break-words">{e.message}</span>
              <span className="text-[11px] text-mute">{when(e.at)} · {tickerOf(e.symbol)} at {formatPrice(e.price, findSymbol(e.symbol)?.precision ?? 5)}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
