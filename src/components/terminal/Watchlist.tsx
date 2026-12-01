'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Download, MoreHorizontal, Plus, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { formatPrice } from '@/chart/format';
import { download } from '@/lib/export';
import { fetchQuotes } from '@/lib/feed/api';
import { findSymbol, SOURCE_NAMES, tickerOf, type MarketSymbol } from '@/lib/market/symbols';
import type { Quote } from '@/lib/market/types';
import { collapseKey, groupEntries, isSection, onlySymbols, SECTION_NAME_LENGTH, sectionName } from '@/lib/watchlist';
import { parseWatchlist } from '@/lib/watchlistFile';
import { useMarketsVersion } from '@/store/markets';
import { useReplay } from '@/store/replay';
import { useRuntime } from '@/store/runtime';
import { activeEntries, activeSymbols, useWorkspace, WATCH_COLUMNS, type WatchColumn } from '@/store/workspace';
import { SymbolIcon } from '@/components/icons/SymbolIcon';
import { IconButton } from '@/components/ui/IconButton';
import { Menu, MenuItem, MenuLabel } from '@/components/ui/Menu';
import { BROKER_TEXT } from './BrokerBadge';
import { SymbolSummary } from './SymbolSummary';

type SortKey = 'symbol' | WatchColumn;
type Sort = { key: SortKey; descending: boolean } | null;
/** What the name field at the top is for. */
type Naming =
  | { kind: 'new' }
  | { kind: 'rename' }
  | { kind: 'section'; before?: string }
  | { kind: 'rename-section'; section: string };

const BATCH = 40;
/** Narrowest and widest track of each column, in rem. */
const COLUMN_WIDTH: Record<WatchColumn, [number, number]> = {
  price: [4.1, 5], change: [3.7, 4.5], changePercent: [3.3, 3.9], bid: [4.1, 5], ask: [4.1, 5],
};
const SYMBOL_WIDTH = 5.5;
const ALL_COLUMNS = Object.keys(WATCH_COLUMNS) as WatchColumn[];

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
    return <span className={value >= 0 ? 'text-up' : 'text-down'}>{value >= 0 ? '' : '−'}{Math.abs(value).toFixed(2)}%</span>;
  }
  if (column === 'change') {
    return <span className={value >= 0 ? 'text-up' : 'text-down'}>{value >= 0 ? '' : '−'}{formatPrice(Math.abs(value), market.precision)}</span>;
  }
  return formatPrice(value, market.precision);
}

/** Flashes green or red for a moment when a price changes. */
function PriceCell({ value, children }: { value: number | null | undefined; children: ReactNode }) {
  const previous = useRef(value);
  const [flash, setFlash] = useState({ count: 0, up: true });
  useEffect(() => {
    const before = previous.current;
    previous.current = value;
    if (value != null && before != null && value !== before) setFlash((f) => ({ count: f.count + 1, up: value > before }));
  }, [value]);
  return (
    <span className="text-right whitespace-nowrap">
      {/* A new key restarts the animation. */}
      <span key={flash.count} className={`rounded-sm px-0.5 -mr-0.5 ${flash.count ? (flash.up ? 'flash-up' : 'flash-down') : ''}`}>{children}</span>
    </span>
  );
}

/** Name field shown while creating or renaming a list or a section. */
function NameForm({ label, initial, maxLength, onSubmit, onCancel }: {
  label: string; initial: string; maxLength: number; onSubmit: (name: string) => void; onCancel: () => void;
}) {
  const [name, setName] = useState(initial);
  return (
    <form className="flex gap-1 border-b border-line p-2" onSubmit={(e) => { e.preventDefault(); onSubmit(name); }}>
      <input autoFocus aria-label={label} placeholder={label} className="field min-w-0" maxLength={maxLength} value={name}
        onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && onCancel()} />
      <button type="submit" className="btn btn-primary">Save</button>
      <button type="button" className="btn" onClick={onCancel}>Cancel</button>
    </form>
  );
}

const rowButton = 'grid size-6 place-items-center rounded text-mute hover:bg-line hover:text-ink pointer-coarse:size-7';

export function Watchlist() {
  const entries = useWorkspace(activeEntries);
  const symbols = useWorkspace(activeSymbols);
  const lists = useWorkspace((s) => s.watchlists);
  const listName = useWorkspace((s) => s.activeWatchlist);
  const columns = useWorkspace((s) => s.watchColumns);
  const collapsed = useWorkspace((s) => s.collapsedSections);
  const current = useWorkspace((s) => s.chart.symbol);
  const replaying = useReplay((s) => s.status !== 'off');
  const [sort, setSort] = useState<Sort>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [naming, setNaming] = useState<Naming | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const actions = useWorkspace.getState();
  useMarketsVersion();
  const quotes = useQuery({
    queryKey: ['quotes', symbols],
    queryFn: () => fetchAll(symbols),
    enabled: symbols.length > 0,
    refetchInterval: 5000,
    placeholderData: (previous) => previous,
  });
  const bySymbol = new Map<string, Quote>((quotes.data ?? []).map((q) => [q.symbol, q]));
  const groups = groupEntries(entries);
  const sections = entries.filter(isSection);
  const folded = (section: string) => collapsed.includes(collapseKey(listName, section));

  /** Sorting reorders the rows inside each section and leaves the saved order alone. */
  const ordered = (rows: string[]) => !sort ? rows : [...rows].sort((a, b) => {
    if (sort.key === 'symbol') return tickerOf(a).localeCompare(tickerOf(b)) * (sort.descending ? -1 : 1);
    const left = bySymbol.get(a)?.[sort.key];
    const right = bySymbol.get(b)?.[sort.key];
    // Rows without data stay at the bottom either way.
    if (left == null || right == null) return Number(left == null) - Number(right == null);
    return (left - right) * (sort.descending ? -1 : 1);
  });

  const importFile = async (chosen: File | undefined) => {
    if (!chosen) return;
    const found = chosen.size < 100_000 ? parseWatchlist(await chosen.text()) : [];
    if (!onlySymbols(found).length) return actions.notify('No supported symbols found in that file.');
    actions.replaceWatchlist(found);
    actions.notify(`Imported ${activeSymbols(useWorkspace.getState()).length} symbols into “${listName}”`);
  };

  const addSymbol = (section?: string | null) => {
    useRuntime.getState().open('watch-search');
    useRuntime.setState({ watchSection: section });
  };

  /** Moves a heading one place up or down among the headings. */
  const nudgeSection = (section: string, step: -1 | 1) => {
    const at = sections.indexOf(section);
    if (at + step < 0 || at + step >= sections.length) return;
    actions.moveWatchSection(section, step < 0 ? sections[at - 1] : (sections[at + 2] ?? null));
  };

  const drop = (target: string | null) => {
    const moved = dragging;
    setDragging(null);
    setOver(null);
    if (!moved || moved === target) return;
    const from = entries.indexOf(moved);
    const to = target === null ? entries.length : entries.indexOf(target);
    if (isSection(moved)) {
      if (target === null) actions.moveWatchSection(moved, null);
      // Dragged downwards, a section lands below the one it is dropped on.
      else if (isSection(target)) actions.moveWatchSection(moved, from < to ? (sections[sections.indexOf(target) + 1] ?? null) : target);
    } else if (target === null) actions.moveInWatchlist(moved, to);
    else if (!isSection(target)) actions.moveInWatchlist(moved, to);
    else if (folded(target)) actions.moveToSection(moved, target);
    // Dropped on an open heading, a market becomes the section's first.
    else actions.moveInWatchlist(moved, from < to ? to : to + 1);
  };

  const dragProps = (entry: string, enabled: boolean) => ({
    draggable: enabled,
    onDragStart: (e: DragEvent) => { setDragging(entry); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', entry); },
    onDragEnd: () => { setDragging(null); setOver(null); },
    onDragOver: (e: DragEvent) => { if (dragging) { e.preventDefault(); setOver(entry); } },
    onDrop: (e: DragEvent) => { e.preventDefault(); e.stopPropagation(); drop(entry); },
  });
  const dropMark = (entry: string) =>
    `${dragging === entry ? 'opacity-50' : ''} ${dragging && over === entry && dragging !== entry ? 'shadow-[inset_0_2px_0_var(--accent)]' : ''}`;

  const cycle = (key: SortKey) => {
    const first = key !== 'symbol';
    setSort(sort?.key !== key ? { key, descending: first } : sort.descending === first ? { key, descending: !first } : null);
  };
  const header = (key: SortKey, label: string, className: string) => (
    <button key={key} type="button" onClick={() => cycle(key)}
      title={key === 'change' || key === 'changePercent' ? 'Binance change is over the last 24 hours' : undefined}
      className={`flex min-w-0 items-center gap-0.5 hover:text-ink ${className} ${sort?.key === key ? 'text-accent' : ''}`}>
      <span className="truncate">{label}</span>
      {sort?.key === key && (sort.descending ? <ArrowDown aria-label="descending" size={11} /> : <ArrowUp aria-label="ascending" size={11} />)}
    </button>
  );
  // The last track holds the row buttons on touch screens; with a mouse they float over the row.
  const template = {
    gridTemplateColumns: `minmax(${SYMBOL_WIDTH}rem,1fr) ${columns.map((c) => `minmax(${COLUMN_WIDTH[c][0]}rem,${COLUMN_WIDTH[c][1]}rem)`).join(' ')} var(--row-actions, 0px)`,
  };
  // Past this the table scrolls sideways instead of squeezing the numbers.
  const minWidth = `${columns.reduce((sum, c) => sum + COLUMN_WIDTH[c][0] + 0.25, SYMBOL_WIDTH + 1.25)}rem`;
  const touchTrack = 'pointer-coarse:[--row-actions:1.75rem]';

  const row = (id: string) => {
    const market = findSymbol(id);
    if (!market) return null;
    const quote = bySymbol.get(id);
    const broker = SOURCE_NAMES[market.source];
    const name = `${market.ticker} (${broker})`;
    const title = quote?.error
      ?? `${market.name} · ${broker}${quote?.bid ? ` · bid ${quote.bid} / ask ${quote.ask}` : ''}`;
    const select = () => { actions.setSymbol(id); if (window.innerWidth < 1024) actions.setPanels({ rightOpen: false }); };
    return (
      <li key={id} data-symbol={id} title={title} style={template} onClick={select} {...dragProps(id, !sort)}
        className={`group relative grid h-[30px] items-center gap-x-1 px-2.5 pointer-coarse:h-10 ${sort ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'} ${touchTrack} ${
          id === current ? 'bg-accent-soft shadow-[inset_0_0_0_1px_var(--accent)]' : 'hover:bg-hover'
        } ${dropMark(id)}`}>
        <button type="button" className="flex h-full min-w-0 cursor-[inherit] items-center gap-2 text-left" aria-current={id === current || undefined}
          onKeyDown={(e: KeyboardEvent) => {
            if (sort || !e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
            e.preventDefault();
            actions.moveInWatchlist(id, entries.indexOf(id) + (e.key === 'ArrowUp' ? -1 : 1));
          }}>
          <SymbolIcon market={market} />
          <span className="truncate font-medium">{market.ticker}</span>
          <span aria-hidden className={`-ml-1 self-start pt-1.5 text-[9px] font-bold pointer-coarse:pt-2.5 ${BROKER_TEXT[market.source]}`}>
            {broker[0]}
          </span>
          <span className="sr-only">{broker}</span>
        </button>
        {columns.map((c) => (
          <PriceCell key={c} value={c === 'price' || c === 'bid' || c === 'ask' ? quote?.[c] : undefined}>
            {cell(quote, c, market)}
          </PriceCell>
        ))}
        {/* Clicks here (and in the menu it opens) must not also select the row. */}
        <span onClick={(e) => e.stopPropagation()}
          className="pointer-events-none absolute inset-y-0 right-1 flex items-center opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:opacity-100">
          <span className="flex items-center rounded bg-raised shadow-sm pointer-coarse:bg-transparent pointer-coarse:shadow-none">
            <Menu width={220}
              trigger={(open, toggle) => (
                <button type="button" aria-label={`More actions for ${name}`} aria-expanded={open} onClick={toggle} className={rowButton}>
                  <MoreHorizontal size={15} />
                </button>
              )}>
              {(close) => (
                <>
                  <MenuItem onClick={() => { actions.removeFromWatchlist(id); close(); }}>Remove {market.ticker}</MenuItem>
                  <MenuItem onClick={() => { setNaming({ kind: 'section', before: id }); close(); }}>Add section above {market.ticker}</MenuItem>
                  {sections.length > 0 && <MenuLabel>Move to section</MenuLabel>}
                  {sections.map((s) => (
                    <MenuItem key={s} onClick={() => { actions.moveToSection(id, s); close(); }}>{sectionName(s)}</MenuItem>
                  ))}
                  {sections.length > 0 && <MenuItem onClick={() => { actions.moveToSection(id, null); close(); }}>Top of the list (no section)</MenuItem>}
                  {lists.length > 1 && <MenuLabel>Move to list</MenuLabel>}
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
            {/* Touch screens have room for one button, so removing is in the menu there. */}
            <button type="button" aria-label={`Remove ${name}`} title="Remove" onClick={() => actions.removeFromWatchlist(id)} className={`${rowButton} pointer-coarse:hidden`}>
              <X size={15} />
            </button>
          </span>
        </span>
      </li>
    );
  };

  const heading = (section: string, count: number) => {
    const title = sectionName(section);
    const closed = folded(section);
    return (
      <li key={section} {...dragProps(section, true)}
        className={`group flex h-[30px] cursor-grab items-center gap-1 border-t border-line pr-1 pl-1.5 text-[11px] text-mute first:border-t-0 active:cursor-grabbing pointer-coarse:h-10 ${dropMark(section)}`}>
        <button type="button" aria-expanded={!closed} onClick={() => actions.toggleSection(section)}
          onKeyDown={(e) => {
            if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
            e.preventDefault();
            nudgeSection(section, e.key === 'ArrowUp' ? -1 : 1);
          }}
          className="flex h-full min-w-0 flex-1 cursor-[inherit] items-center gap-1 text-left hover:text-ink">
          {closed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
          <span className="truncate font-semibold tracking-wide uppercase">{title}</span>
          {closed && <span>({count})</span>}
        </button>
        <span className="flex items-center opacity-0 group-hover:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100">
          <button type="button" aria-label={`Add to section ${title}`} title="Add symbol to this section" className={rowButton}
            onClick={() => { if (closed) actions.toggleSection(section); addSymbol(section); }}>
            <Plus size={15} />
          </button>
          <Menu width={220}
            trigger={(open, toggle) => (
              <button type="button" aria-label={`More actions for section ${title}`} aria-expanded={open} onClick={toggle} className={rowButton}>
                <MoreHorizontal size={15} />
              </button>
            )}>
            {(close) => (
              <>
                <MenuItem onClick={() => { setNaming({ kind: 'rename-section', section }); close(); }}>Rename section…</MenuItem>
                <MenuItem onClick={() => { setNaming({ kind: 'section', before: section }); close(); }}>Add section above…</MenuItem>
                {sections.indexOf(section) > 0 && <MenuItem onClick={() => { nudgeSection(section, -1); close(); }}>Move section up</MenuItem>}
                {sections.indexOf(section) < sections.length - 1 && (
                  <MenuItem onClick={() => { nudgeSection(section, 1); close(); }}>Move section down</MenuItem>
                )}
                <MenuItem hint="Keeps its markets" onClick={() => { actions.removeSection(section); close(); }}>Remove section</MenuItem>
              </>
            )}
          </Menu>
        </span>
      </li>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-0.5 border-b border-line px-1.5">
        <div className="min-w-0 flex-1">
          <Menu width={240}
            trigger={(open, toggle) => (
              <button type="button" aria-label="Watchlists" aria-expanded={open} onClick={toggle}
                className="touch-target flex h-8 max-w-full items-center gap-1 rounded px-1.5 text-sm font-semibold hover:bg-hover">
                <span className="truncate">{listName}</span><ChevronDown size={16} />
              </button>
            )}>
            {(close) => (
              <>
                <MenuLabel>Watchlists</MenuLabel>
                {lists.map((w) => (
                  <MenuItem key={w.name} active={w.name === listName} hint={`${onlySymbols(w.symbols).length}`} onClick={() => { actions.setActiveWatchlist(w.name); close(); }}>
                    {w.name}
                  </MenuItem>
                ))}
                <div className="my-1 border-t border-line" />
                <MenuItem onClick={() => { setNaming({ kind: 'new' }); close(); }}>New list…</MenuItem>
                <MenuItem onClick={() => { setNaming({ kind: 'rename' }); close(); }}>Rename this list…</MenuItem>
                <MenuItem onClick={() => {
                  void navigator.clipboard.writeText(entries.join(', ')).then(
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
        <IconButton label="Add symbol" onClick={() => addSymbol()}><Plus size={20} strokeWidth={1.6} /></IconButton>
        <IconButton label="Import list (CSV, text or JSON)" onClick={() => file.current?.click()}><Download size={18} strokeWidth={1.6} /></IconButton>
        <IconButton label="Export list" disabled={!symbols.length}
          onClick={() => download(new Blob([JSON.stringify({ name: listName, symbols: entries }, null, 2)], { type: 'application/json' }), 'watchlist.json')}>
          <Upload size={18} strokeWidth={1.6} />
        </IconButton>
        <Menu width={220}
          trigger={(open, toggle) => (
            <IconButton label="Watchlist options" active={open} onClick={toggle}><MoreHorizontal size={20} strokeWidth={1.6} /></IconButton>
          )}>
          {(close) => (
            <>
              <MenuItem onClick={() => { setNaming({ kind: 'section' }); close(); }}>Add section…</MenuItem>
              {sections.length > 0 && (
                <MenuItem onClick={() => {
                  const open = sections.some((s) => !folded(s));
                  for (const s of sections) if (folded(s) !== open) actions.toggleSection(s);
                  close();
                }}>{sections.some((s) => !folded(s)) ? 'Collapse all sections' : 'Expand all sections'}</MenuItem>
              )}
              <MenuItem onClick={() => { useRuntime.getState().open('screener'); close(); }}>Market screener</MenuItem>
              <div className="my-1 border-t border-line" />
              <MenuLabel>Columns</MenuLabel>
              {ALL_COLUMNS.map((c) => (
                <MenuItem key={c} active={columns.includes(c)} hint={columns.includes(c) ? 'Shown' : ''}
                  onClick={() => actions.setWatchColumns(ALL_COLUMNS.filter((k) => (k === c ? !columns.includes(c) : columns.includes(k))))}>
                  {WATCH_COLUMNS[c]}
                </MenuItem>
              ))}
            </>
          )}
        </Menu>
        <input ref={file} type="file" accept=".csv,.txt,.json" className="hidden"
          onChange={(e) => { void importFile(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      {naming && (
        <NameForm key={`${naming.kind}:${'section' in naming ? naming.section : ''}`}
          label={naming.kind === 'new' || naming.kind === 'rename' ? 'List name' : 'Section name'}
          maxLength={naming.kind === 'new' || naming.kind === 'rename' ? 60 : SECTION_NAME_LENGTH}
          initial={naming.kind === 'rename' ? listName : naming.kind === 'rename-section' ? sectionName(naming.section) : ''}
          onCancel={() => setNaming(null)}
          onSubmit={(name) => {
            const saved = naming.kind === 'new' ? actions.createWatchlist(name)
              : naming.kind === 'rename' ? actions.renameWatchlist(listName, name)
              : naming.kind === 'section' ? actions.addSection(name, naming.before)
              : actions.renameSection(naming.section, name);
            if (saved) setNaming(null);
          }} />
      )}
      {quotes.isError && <p role="alert" className="px-2.5 py-1 text-[11px] text-down">Quotes are not updating.</p>}
      {replaying && <p role="status" className="px-2.5 py-1 text-[11px] text-accent">These are live prices, not replay prices.</p>}
      <div className="flex min-h-0 flex-1 flex-col overflow-x-auto">
        <div style={{ minWidth }} className="flex min-h-0 flex-1 flex-col">
          <div style={template} className={`grid h-7 shrink-0 items-center gap-x-1 border-b border-line px-2.5 text-[11px] text-mute ${touchTrack}`}>
            {header('symbol', 'Symbol', 'justify-start')}
            {columns.map((c) => header(c, WATCH_COLUMNS[c], 'justify-end'))}
          </div>
          <ul aria-label={`Markets in ${listName}`} className="min-h-0 flex-1 overflow-y-auto pb-2"
            onDragOver={(e) => { if (dragging && e.target === e.currentTarget) { e.preventDefault(); setOver(null); } }}
            onDrop={(e) => { e.preventDefault(); drop(null); }}>
            {groups.flatMap((group) => [
              ...(group.section ? [heading(group.section, group.symbols.length)] : []),
              ...(group.section && folded(group.section) ? [] : ordered(group.symbols).map(row)),
            ])}
            {!entries.length && <li className="p-4 text-center text-mute">This list is empty. Use + to add markets.</li>}
          </ul>
        </div>
      </div>
      {symbols.some((id) => bySymbol.has(id) && bySymbol.get(id)!.price == null) && (
        <p className="border-t border-line px-2.5 py-1 text-[11px] text-mute">“—” means that broker gave no data.</p>
      )}
      <SymbolSummary />
    </div>
  );
}
