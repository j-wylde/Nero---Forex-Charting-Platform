'use client';

import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Columns3, Download, MoreHorizontal, Plus, Radar, Upload, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { formatPrice } from '@/chart/format';
import { download } from '@/lib/export';
import { fetchQuotes } from '@/lib/feed/api';
import { findSymbol, SOURCE_NAMES, tickerOf, type MarketSymbol } from '@/lib/market/symbols';
import type { Quote } from '@/lib/market/types';
import { parseWatchlist } from '@/lib/watchlistFile';
import { useMarketsVersion } from '@/store/markets';
import { useReplay } from '@/store/replay';
import { useRuntime } from '@/store/runtime';
import { activeSymbols, useWorkspace, WATCH_COLUMNS, type WatchColumn } from '@/store/workspace';
import { IconButton } from '@/components/ui/IconButton';
import { Menu, MenuItem, MenuLabel } from '@/components/ui/Menu';

type SortKey = 'symbol' | WatchColumn;
type Sort = { key: SortKey; descending: boolean } | null;

const BATCH = 40;

/** Quotes are requested in batches that fit one API call each. */
async function fetchAll(symbols: string[]): Promise<Quote[]> {
  const batches = [];
  for (let i = 0; i < symbols.length; i += BATCH) batches.push(fetchQuotes(symbols.slice(i, i + BATCH)));
  return (await Promise.all(batches)).flat();
}

function cell(quote: Quote | undefined, column: WatchColumn, market: MarketSymbol) {
  const value = quote?.[column];
  if (value == null) return <span className="text-mute">—</span>;
  if (column === 'changePercent') {
    return <span className={value >= 0 ? 'text-up' : 'text-down'}>{value >= 0 ? '+' : ''}{value.toFixed(2)}%</span>;
  }
  if (column === 'change') {
    return <span className={value >= 0 ? 'text-up' : 'text-down'}>{value >= 0 ? '+' : '−'}{formatPrice(Math.abs(value), market.precision)}</span>;
  }
  return formatPrice(value, market.precision);
}

/** Name field shown while creating or renaming a list. */
function NameForm({ initial, onSubmit, onCancel }: { initial: string; onSubmit: (name: string) => void; onCancel: () => void }) {
  const [name, setName] = useState(initial);
  return (
    <form className="flex gap-1 px-2 pb-1" onSubmit={(e) => { e.preventDefault(); onSubmit(name); }}>
      <input autoFocus aria-label="List name" className="field !h-8" maxLength={60} value={name}
        onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && onCancel()} />
      <button type="submit" className="btn btn-primary">Save</button>
      <button type="button" className="btn" onClick={onCancel}>Cancel</button>
    </form>
  );
}

export function Watchlist() {
  const watchlist = useWorkspace(activeSymbols);
  const lists = useWorkspace((s) => s.watchlists);
  const listName = useWorkspace((s) => s.activeWatchlist);
  const columns = useWorkspace((s) => s.watchColumns);
  const current = useWorkspace((s) => s.chart.symbol);
  const replaying = useReplay((s) => s.status !== 'off');
  const [sort, setSort] = useState<Sort>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [naming, setNaming] = useState<'new' | 'rename' | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const actions = useWorkspace.getState();
  useMarketsVersion();
  const quotes = useQuery({
    queryKey: ['quotes', watchlist],
    queryFn: () => fetchAll(watchlist),
    enabled: watchlist.length > 0 && !replaying,
    refetchInterval: 5000,
    placeholderData: (previous) => previous,
  });
  // Live prices would give away what happens next in a replay.
  const bySymbol = new Map<string, Quote>(replaying ? [] : (quotes.data ?? []).map((q) => [q.symbol, q]));
  const rows = !sort
    ? watchlist
    : [...watchlist].sort((a, b) => {
        if (sort.key === 'symbol') return tickerOf(a).localeCompare(tickerOf(b)) * (sort.descending ? -1 : 1);
        const left = bySymbol.get(a)?.[sort.key];
        const right = bySymbol.get(b)?.[sort.key];
        // Rows without data stay at the bottom either way.
        if (left == null || right == null) return Number(left == null) - Number(right == null);
        return (left - right) * (sort.descending ? -1 : 1);
      });

  const importFile = async (chosen: File | undefined) => {
    if (!chosen) return;
    const symbols = chosen.size < 100_000 ? parseWatchlist(await chosen.text()) : [];
    if (!symbols.length) return actions.notify('No supported symbols found in that file.');
    actions.replaceWatchlist(symbols);
    actions.notify(`Imported ${activeSymbols(useWorkspace.getState()).length} symbols into “${listName}”`);
  };

  const cycle = (key: SortKey) => {
    const first = key !== 'symbol';
    setSort(sort?.key !== key ? { key, descending: first } : sort.descending === first ? { key, descending: !first } : null);
  };
  const header = (key: SortKey, label: string, className: string) => (
    <button key={key} type="button" className={`${className} truncate hover:text-ink ${sort?.key === key ? 'text-accent' : ''}`} onClick={() => cycle(key)}>
      {label}{sort?.key === key ? (sort.descending ? ' ↓' : ' ↑') : ''}
    </button>
  );
  const template = { gridTemplateColumns: `minmax(5.5rem,1fr) repeat(${columns.length}, minmax(4.6rem,auto)) 2.75rem` };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-0.5 px-2 py-1">
        <div className="min-w-0 flex-1">
          <Menu width={240}
            trigger={(open, toggle) => (
              <button type="button" aria-label="Watchlists" aria-expanded={open} onClick={toggle} className="flex max-w-full items-center gap-1 rounded px-1 py-1 font-semibold hover:bg-hover">
                <span className="truncate">{listName}</span><ChevronDown size={14} />
              </button>
            )}>
            {(close) => (
              <>
                <MenuLabel>Watchlists</MenuLabel>
                {lists.map((w) => (
                  <MenuItem key={w.name} active={w.name === listName} hint={`${w.symbols.length}`} onClick={() => { actions.setActiveWatchlist(w.name); close(); }}>
                    {w.name}
                  </MenuItem>
                ))}
                <div className="my-1 border-t border-line" />
                <MenuItem onClick={() => { setNaming('new'); close(); }}>New list…</MenuItem>
                <MenuItem onClick={() => { setNaming('rename'); close(); }}>Rename this list…</MenuItem>
                <MenuItem onClick={() => {
                  void navigator.clipboard.writeText(watchlist.join(', ')).then(
                    () => actions.notify('Symbols copied. Paste them anywhere to share the list.'),
                    () => actions.notify('Your browser blocked copying.'));
                  close();
                }}>Copy symbols to share</MenuItem>
                <MenuItem onClick={() => { if (window.confirm(`Delete the list “${listName}”?`)) actions.deleteWatchlist(listName); close(); }}>
                  Delete this list
                </MenuItem>
              </>
            )}
          </Menu>
        </div>
        <IconButton label="Add symbol" onClick={() => useRuntime.getState().open('watch-search')}><Plus size={15} /></IconButton>
        <IconButton label="Market screener" onClick={() => useRuntime.getState().open('screener')}><Radar size={15} /></IconButton>
        <Menu width={180}
          trigger={(open, toggle) => <IconButton label="Columns" active={open} onClick={toggle}><Columns3 size={15} /></IconButton>}>
          {() => (
            <>
              <MenuLabel>Columns</MenuLabel>
              {(Object.keys(WATCH_COLUMNS) as WatchColumn[]).map((c) => (
                <MenuItem key={c} active={columns.includes(c)} hint={columns.includes(c) ? 'Shown' : ''}
                  onClick={() => actions.setWatchColumns((Object.keys(WATCH_COLUMNS) as WatchColumn[]).filter((k) => (k === c ? !columns.includes(c) : columns.includes(k))))}>
                  {WATCH_COLUMNS[c]}
                </MenuItem>
              ))}
            </>
          )}
        </Menu>
        <IconButton label="Import list (CSV, text or JSON)" onClick={() => file.current?.click()}><Upload size={14} /></IconButton>
        <IconButton label="Export list" disabled={!watchlist.length}
          onClick={() => download(new Blob([JSON.stringify({ name: listName, symbols: watchlist }, null, 2)], { type: 'application/json' }), 'watchlist.json')}>
          <Download size={14} />
        </IconButton>
        <input ref={file} type="file" accept=".csv,.txt,.json" className="hidden"
          onChange={(e) => { void importFile(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      {naming && (
        <NameForm key={naming} initial={naming === 'rename' ? listName : ''} onCancel={() => setNaming(null)}
          onSubmit={(name) => {
            if (naming === 'new' ? actions.createWatchlist(name) : actions.renameWatchlist(listName, name)) setNaming(null);
          }} />
      )}
      {quotes.isError && !replaying && <p role="alert" className="px-2 py-1 text-[11px] text-down">Quotes are not updating.</p>}
      {replaying && <p role="status" className="px-2 py-1 text-[11px] text-accent">Live prices are hidden during bar replay.</p>}
      <div className="flex min-h-0 flex-1 flex-col overflow-x-auto">
        <div className="flex min-h-0 w-max min-w-full flex-1 flex-col">
          <div style={template} className="grid gap-1 border-b border-line px-2 pb-1 text-[11px] text-mute">
            {header('symbol', 'Symbol', 'text-left')}
            {columns.map((c) => header(c, WATCH_COLUMNS[c], 'text-right'))}
            <span />
          </div>
          <ul className="min-h-0 flex-1 overflow-y-auto">
            {rows.map((id) => {
              const market = findSymbol(id)!;
              const quote = bySymbol.get(id);
              const name = `${market.ticker} (${SOURCE_NAMES[market.source]})`;
              const title = quote?.error
                ?? `${market.name}${quote?.bid ? ` · bid ${quote.bid} / ask ${quote.ask}` : ''}`;
              return (
                <li key={id} title={title} draggable={!sort} style={template}
                  onDragStart={(e) => { setDragging(id); e.dataTransfer.effectAllowed = 'move'; }}
                  onDragEnd={() => setDragging(null)}
                  onDragOver={(e) => dragging && e.preventDefault()}
                  onDrop={(e) => { e.preventDefault(); if (dragging) actions.moveInWatchlist(dragging, watchlist.indexOf(id)); }}
                  className={`group grid items-center gap-1 px-2 hover:bg-hover ${id === current ? 'bg-accent-soft' : ''} ${dragging === id ? 'opacity-50' : ''}`}>
                  <button type="button" className="touch-target min-w-0 py-1.5 text-left"
                    onClick={() => { actions.setSymbol(id); if (window.innerWidth < 1024) actions.setPanels({ rightOpen: false }); }}
                    onKeyDown={(e) => {
                      if (sort || !e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
                      e.preventDefault();
                      actions.moveInWatchlist(id, watchlist.indexOf(id) + (e.key === 'ArrowUp' ? -1 : 1));
                    }}>
                    <span className="block truncate font-medium">{market.ticker}</span>
                    <span className="block truncate text-[10px] text-mute">{SOURCE_NAMES[market.source]}</span>
                  </button>
                  {columns.map((c) => <span key={c} className="text-right whitespace-nowrap">{cell(quote, c, market)}</span>)}
                  <span className="flex justify-end text-mute opacity-0 group-hover:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100">
                    {lists.length > 1 && (
                      <Menu width={200}
                        trigger={(open, toggle) => (
                          <button type="button" aria-label={`Move ${name}`} aria-expanded={open} onClick={toggle} className="p-0.5 hover:text-ink"><MoreHorizontal size={13} /></button>
                        )}>
                        {(close) => (
                          <>
                            <MenuLabel>Move {market.ticker} to</MenuLabel>
                            {lists.filter((w) => w.name !== listName).map((w) => (
                              <MenuItem key={w.name} onClick={() => {
                                actions.addToWatchlist(id, w.name);
                                // Keep it here if the other list could not take it.
                                if (useWorkspace.getState().watchlists.find((l) => l.name === w.name)?.symbols.includes(id)) {
                                  actions.removeFromWatchlist(id);
                                }
                                close();
                              }}>{w.name}</MenuItem>
                            ))}
                          </>
                        )}
                      </Menu>
                    )}
                    <button type="button" aria-label={`Remove ${name}`} onClick={() => actions.removeFromWatchlist(id)} className="p-0.5 hover:text-down">
                      <X size={13} />
                    </button>
                  </span>
                </li>
              );
            })}
            {!watchlist.length && <li className="p-4 text-center text-mute">This list is empty. Use + to add markets.</li>}
          </ul>
        </div>
      </div>
      <p className="border-t border-line px-2 py-1 text-[10px] text-mute">
        “—” means that broker gave no data. Binance change is rolling 24h.
      </p>
    </div>
  );
}
