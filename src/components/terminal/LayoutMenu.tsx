'use client';

import { ChevronDown, Copy, LayoutTemplate, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { GRIDS, getGrid, type Grid, type SyncOptions } from '@/lib/layouts';
import { tickerOf } from '@/lib/market/symbols';
import { useWorkspace, type LayoutDocument } from '@/store/workspace';
import { IconButton } from '@/components/ui/IconButton';
import { Menu, MenuLabel } from '@/components/ui/Menu';

function NameForm({ label, initial, onSubmit }: { label: string; initial: string; onSubmit: (name: string) => void }) {
  const [name, setName] = useState(initial);
  return (
    <form className="flex gap-1.5 px-3 py-1.5" onSubmit={(e) => { e.preventDefault(); if (name.trim()) onSubmit(name); }}>
      <input className="field" aria-label={label} placeholder={label} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
      <button type="submit" className="btn" disabled={!name.trim()}>Save</button>
    </form>
  );
}

/** A small drawing of how the charts are arranged. */
function GridIcon({ grid }: { grid: Grid }) {
  return (
    <span aria-hidden className="grid h-5 w-7 gap-px"
      style={{ gridTemplateColumns: `repeat(${grid.columns}, 1fr)`, gridTemplateRows: `repeat(${grid.rows}, 1fr)` }}>
      {Array.from({ length: grid.count }, (_, i) => (
        <span key={i} className="border border-current" style={grid.tallFirst && i === 0 ? { gridRow: 'span 2' } : undefined} />
      ))}
    </span>
  );
}

const SYNC: Array<{ id: keyof SyncOptions; label: string }> = [
  { id: 'symbol', label: 'Same market on all charts' },
  { id: 'timeframe', label: 'Same timeframe on all charts' },
  { id: 'crosshair', label: 'Linked crosshair' },
];

/** What a layout keeps; which chart is selected does not count as a change. */
function fingerprint({ multi, ...chart }: LayoutDocument) {
  return JSON.stringify(multi ? [multi.grid, multi.sync, multi.panes] : chart);
}

export function LayoutMenu() {
  const layouts = useWorkspace((s) => s.layouts);
  const activeId = useWorkspace((s) => s.activeLayoutId);
  const chart = useWorkspace((s) => s.chart);
  const multi = useWorkspace((s) => s.multi);
  const [renaming, setRenaming] = useState<string | null>(null);
  const active = layouts.find((l) => l.id === activeId);
  const current: LayoutDocument = multi.grid === '1'
    ? chart
    : { ...chart, multi: { ...multi, panes: multi.panes.map((p, i) => (i === multi.active ? chart : p)) } };
  const dirty = active && fingerprint(active.document) !== fingerprint(current);
  const actions = useWorkspace.getState();

  return (
    <Menu width={300}
      trigger={(open, toggle) => (
        <IconButton label="Saved layouts" active={open} onClick={toggle}>
          <LayoutTemplate size={22} strokeWidth={1.5} />
          <span className="hidden max-w-32 truncate xl:inline">{active?.name ?? 'Layouts'}{dirty ? ' •' : ''}</span>
          <ChevronDown size={17} strokeWidth={1.5} />
        </IconButton>
      )}>
      {(close) => (
        <>
          <MenuLabel>Charts on screen</MenuLabel>
          <div className="grid grid-cols-4 gap-1 px-3 pb-1">
            {GRIDS.map((g) => (
              <button key={g.id} type="button" aria-label={g.label} data-tip={g.label} aria-pressed={multi.grid === g.id}
                onClick={() => actions.setGrid(g.id)}
                className={`flex h-9 items-center justify-center rounded border ${multi.grid === g.id ? 'border-accent text-accent' : 'border-line text-mute hover:bg-hover'}`}>
                <GridIcon grid={g} />
              </button>
            ))}
          </div>
          {getGrid(multi.grid).count > 1 && SYNC.map((option) => (
            <label key={option.id} className="flex items-center gap-2 px-3 py-1">
              <input type="checkbox" className="size-4 accent-(--accent)" checked={multi.sync[option.id]}
                onChange={(e) => actions.setSync({ [option.id]: e.target.checked })} />
              {option.label}
            </label>
          ))}
          <div className="my-1 border-t border-line" />
          {active && (
            <div className="px-3 py-1.5">
              <button type="button" className="btn btn-primary w-full" disabled={!dirty} onClick={() => actions.updateLayout(active.id)}>
                {dirty ? `Save changes to “${active.name.slice(0, 24)}”` : 'All changes saved'}
              </button>
            </div>
          )}
          <MenuLabel>Save current chart as</MenuLabel>
          <NameForm key={layouts.length} label="Layout name" initial="" onSubmit={(n) => actions.saveLayout(n)} />
          <MenuLabel>Saved layouts</MenuLabel>
          {!layouts.length && <p className="px-3 pb-2 text-mute">Nothing saved yet. A layout keeps each chart’s market, timeframe, chart type, indicators, scripts and settings.</p>}
          {layouts.map((l) =>
            renaming === l.id ? (
              <NameForm key={l.id} label="New name" initial={l.name} onSubmit={(n) => { actions.renameLayout(l.id, n); setRenaming(null); }} />
            ) : (
              <div key={l.id} className="flex items-center pr-1 hover:bg-hover">
                <button type="button" className={`min-w-0 flex-1 px-3 py-1.5 text-left ${l.id === activeId ? 'text-accent' : ''}`}
                  onClick={() => { actions.loadLayout(l.id); close(); }}>
                  <span className="block truncate">{l.name}</span>
                  <span className="text-[11px] text-mute">
                    {tickerOf(l.document.symbol)} · {l.document.timeframe}{l.document.multi ? ` · ${getGrid(l.document.multi.grid).count} charts` : ''}
                  </span>
                </button>
                <IconButton label={`Rename ${l.name}`} onClick={() => setRenaming(l.id)}><Pencil size={16} /></IconButton>
                <IconButton label={`Duplicate ${l.name}`} onClick={() => actions.duplicateLayout(l.id)}><Copy size={16} /></IconButton>
                <IconButton label={`Delete ${l.name}`} onClick={() => window.confirm(`Delete layout “${l.name}”?`) && actions.deleteLayout(l.id)}><Trash2 size={16} /></IconButton>
              </div>
            ),
          )}
          <p className="border-t border-line px-3 pt-2 pb-1 text-[11px] text-mute">Drawings are saved per market and appear in every layout.</p>
        </>
      )}
    </Menu>
  );
}
