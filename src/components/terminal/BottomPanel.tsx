'use client';

import { Eye, EyeOff, Lock, LockOpen, Settings2, Trash2, X } from 'lucide-react';
import { lazy, Suspense } from 'react';
import { formatCompact, formatPrice, formatTime } from '@/chart/format';
import { DRAWING_META } from '@/lib/drawings/model';
import { instanceLabel } from '@/lib/indicators/registry';
import { findSymbol } from '@/lib/market/symbols';
import { useActivePane, useRuntime } from '@/store/runtime';
import { useWorkspace, type PanelState } from '@/store/workspace';
import { AlertsPanel } from '@/components/alerts/AlertsPanel';
import { JournalPanel } from '@/components/journal/JournalPanel';
import { IconButton } from '@/components/ui/IconButton';
import { ResizeHandle } from './ResizeHandle';

function DataWindow() {
  const { symbol, timeframe, indicators, settings } = useWorkspace((s) => s.chart);
  const legend = useActivePane((p) => p.legend);
  const market = findSymbol(symbol)!;
  const c = legend.candle;
  if (!c) return <p className="p-3 text-mute">No bar data yet.</p>;
  const daily = /[DWM]$/.test(timeframe);
  const cell = (label: string, value: string, color?: string) => (
    <div key={label} className="flex justify-between gap-3 border-b border-line/60 py-1">
      <span className="text-mute">{label}</span><span style={{ color }}>{value}</span>
    </div>
  );
  return (
    <div className="grid content-start gap-x-8 p-3 sm:grid-cols-2 lg:grid-cols-4">
      <section>
        <h3 className="font-semibold">{market.ticker}</h3>
        {cell('Time', formatTime(c.time, settings.timezone, daily))}
        {cell('Open', formatPrice(c.open, market.precision))}
        {cell('High', formatPrice(c.high, market.precision))}
        {cell('Low', formatPrice(c.low, market.precision))}
        {cell('Close', formatPrice(c.close, market.precision))}
        {cell('Volume', formatCompact(c.volume))}
      </section>
      {indicators.map((i) => {
        const values = legend.indicators[i.uid] ?? [];
        if (!values.length || i.hidden) return null;
        return (
          <section key={i.uid}>
            <h3 className="font-semibold">{instanceLabel(i)}</h3>
            {values.map((v) => cell(v.label, Number.isFinite(v.value) ? (Math.abs(v.value) < 1000 ? v.value.toFixed(market.precision > 3 ? 5 : 3) : formatCompact(v.value)) : '—', v.color))}
          </section>
        );
      })}
    </div>
  );
}

function ObjectTree() {
  const symbol = useWorkspace((s) => s.chart.symbol);
  const indicators = useWorkspace((s) => s.chart.indicators);
  const drawings = useWorkspace((s) => s.drawings[s.chart.symbol]) ?? [];
  const selected = useWorkspace((s) => s.selectedDrawing);
  const w = useWorkspace.getState();
  const market = findSymbol(symbol)!;

  return (
    <div className="grid content-start gap-4 p-3 md:grid-cols-2">
      <section>
        <h3 className="mb-1 font-semibold">Drawings on {market.ticker}</h3>
        {!drawings.length && <p className="text-mute">No drawings. Pick a tool and click the chart.</p>}
        <ul>
          {drawings.map((d) => (
            <li key={d.id} className={`flex items-center rounded ${d.id === selected ? 'bg-accent-soft' : 'hover:bg-hover'}`}>
              <button type="button" className="min-w-0 flex-1 truncate px-2 py-1 text-left" onClick={() => w.select(d.id)}>
                <span style={{ color: d.style.color }}>■ </span>{DRAWING_META[d.type].label}
                <span className="text-mute"> {d.type === 'text' ? d.text : formatPrice(d.points[0].price, market.precision)}</span>
              </button>
              <IconButton label={d.hidden ? 'Show' : 'Hide'} onClick={() => w.updateDrawing(d.id, { hidden: !d.hidden })}>{d.hidden ? <EyeOff size={16} /> : <Eye size={16} />}</IconButton>
              <IconButton label={d.locked ? 'Unlock' : 'Lock'} onClick={() => w.updateDrawing(d.id, { locked: !d.locked })}>{d.locked ? <Lock size={16} /> : <LockOpen size={16} />}</IconButton>
              <IconButton label="Delete" onClick={() => w.removeDrawing(d.id)}><Trash2 size={16} /></IconButton>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h3 className="mb-1 font-semibold">Indicators</h3>
        {!indicators.length && <p className="text-mute">No indicators on this chart.</p>}
        <ul>
          {indicators.map((i) => (
            <li key={i.uid} className="flex items-center rounded hover:bg-hover">
              <span className="min-w-0 flex-1 truncate px-2">{instanceLabel(i)}</span>
              <IconButton label={i.hidden ? 'Show' : 'Hide'} onClick={() => w.updateIndicator(i.uid, { hidden: !i.hidden })}>{i.hidden ? <EyeOff size={16} /> : <Eye size={16} />}</IconButton>
              <IconButton label="Settings" onClick={() => useRuntime.setState({ editingIndicator: i.uid })}><Settings2 size={16} /></IconButton>
              <IconButton label="Remove" onClick={() => w.removeIndicator(i.uid)}><Trash2 size={16} /></IconButton>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

// The code editor is large, so it loads only when first opened.
const ScriptEditor = lazy(() => import('@/components/script/ScriptEditor').then((m) => ({ default: m.ScriptEditor })));
const StrategyTester = lazy(() => import('@/components/script/StrategyTester').then((m) => ({ default: m.StrategyTester })));

type Tab = PanelState['bottomTab'];

const TABS: Array<{ id: Tab; label: string; tall?: boolean; content: () => React.ReactNode }> = [
  { id: 'editor', label: 'Script editor', tall: true, content: () => <ScriptEditor /> },
  { id: 'tester', label: 'Strategy tester', tall: true, content: () => <StrategyTester /> },
  { id: 'alerts', label: 'Alerts', content: () => <AlertsPanel /> },
  { id: 'journal', label: 'Trading journal', content: () => <JournalPanel /> },
  { id: 'data', label: 'Data window', content: () => <DataWindow /> },
  { id: 'objects', label: 'Object tree', content: () => <ObjectTree /> },
];

/** Height the editor and tester need to be usable. */
const TALL = 360;

export function openBottomTab(id: Tab) {
  const { panels, setPanels } = useWorkspace.getState();
  const tall = TABS.find((t) => t.id === id)?.tall;
  setPanels({ bottomOpen: true, bottomTab: id, ...(tall && panels.bottomHeight < TALL ? { bottomHeight: TALL } : {}) });
}

export function BottomPanel() {
  const { bottomOpen, bottomTab, bottomHeight } = useWorkspace((s) => s.panels);
  const setPanels = useWorkspace.getState().setPanels;
  if (!bottomOpen) return null;
  const tab = TABS.find((t) => t.id === bottomTab) ?? TABS[0];
  return (
    <section aria-label="Bottom panel" style={{ height: bottomHeight }} className="anim-rise relative flex max-h-[70dvh] shrink-0 flex-col bg-panel">
      <ResizeHandle axis="y" value={bottomHeight} min={110} max={700} onChange={(v) => setPanels({ bottomHeight: v })} />
      <header className="flex shrink-0 items-center gap-1 border-b border-line px-1">
        <div role="tablist" className="flex min-w-0 flex-1 overflow-x-auto">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab.id === t.id} onClick={() => openBottomTab(t.id)}
              className={`touch-target shrink-0 border-b-2 px-3.5 py-2 text-sm ${tab.id === t.id ? 'border-accent text-accent' : 'border-transparent text-mute'}`}>
              {t.label}
            </button>
          ))}
        </div>
        <IconButton label="Close bottom panel" onClick={() => setPanels({ bottomOpen: false })}><X size={19} /></IconButton>
      </header>
      <div className="min-h-0 flex-1 overflow-auto">
        <Suspense fallback={<p className="p-3 text-mute">Loading…</p>}>{tab.content()}</Suspense>
      </div>
    </section>
  );
}
