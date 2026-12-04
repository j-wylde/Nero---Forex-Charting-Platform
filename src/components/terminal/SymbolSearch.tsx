'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Check, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { fetchProviderStatus, searchBrokerMarkets } from '@/lib/feed/api';
import { CATEGORY_LABELS, searchSymbols, SOURCE_NAMES, SOURCE_ORDER, type MarketSymbol } from '@/lib/market/symbols';
import type { Category, ProviderId } from '@/lib/market/types';
import { rememberMarkets } from '@/store/markets';
import { useRuntime } from '@/store/runtime';
import { safeStorage } from '@/store/storage';
import { activeSymbols, useWorkspace } from '@/store/workspace';
import { Dialog } from '@/components/ui/Dialog';
import { BrokerBadge } from './BrokerBadge';

const CATEGORIES: Array<Category | 'all'> = [
  'all', 'forex', 'metals', 'indices', 'commodities', 'crypto', 'stocks', 'etfs', 'synthetics',
];
const BROKER_KEY = 'forexcharts.search.broker';

function savedBroker(): ProviderId | 'all' {
  try {
    const saved = safeStorage.getItem(BROKER_KEY) as string | null;
    return SOURCE_ORDER.includes(saved as ProviderId) ? (saved as ProviderId) : 'all';
  } catch {
    return 'all';
  }
}

/** Waits for typing to pause before asking the server. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

export function SymbolSearch() {
  const adding = useRuntime((s) => s.dialog === 'watch-search');
  const [query, setQuery] = useState(useRuntime.getState().dialogQuery);
  const [category, setCategory] = useState<Category | 'all'>('all');
  const [broker, setBroker] = useState<ProviderId | 'all'>(savedBroker);
  const [index, setIndex] = useState(0);
  const watchlist = useWorkspace(activeSymbols);
  const status = useQuery({ queryKey: ['provider-status'], queryFn: fetchProviderStatus, staleTime: 60_000 });
  const settled = useSettled(query, 200);
  const remote = useQuery({
    queryKey: ['market-search', settled, category, broker],
    queryFn: ({ signal }) => searchBrokerMarkets(settled, category, broker, signal),
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  });
  const close = () => useRuntime.getState().open(null);

  const usable = (id: ProviderId) =>
    status.data?.providers.find((p) => p.id === id)?.configured !== false &&
    !status.data?.providers.find((p) => p.id === id)?.blocked;
  // The built-in catalogue answers at once; the brokers' full lists follow.
  const current = remote.data && !remote.isPlaceholderData && settled === query ? remote.data : null;
  const results = current ? current.markets : searchSymbols(query, category, broker).filter((s) => usable(s.source));
  const problems = (current?.sources ?? remote.data?.sources ?? []).filter(
    (s) => s.message && (broker === 'all' || s.id === broker),
  );

  const choose = (symbol: MarketSymbol) => {
    rememberMarkets([symbol]);
    const w = useWorkspace.getState();
    if (adding) {
      if (watchlist.includes(symbol.id)) w.removeFromWatchlist(symbol.id);
      else w.addToWatchlist(symbol.id, undefined, useRuntime.getState().watchSection);
    } else {
      w.setSymbol(symbol.id);
      close();
    }
  };

  const chip = (selected: boolean) =>
    `touch-target shrink-0 rounded-full border px-3 py-1 text-xs ${
      selected ? 'border-accent bg-accent-soft text-accent' : 'border-line text-mute hover:bg-hover'
    }`;

  return (
    <Dialog title={adding ? 'Add to watchlist' : 'Symbol search'} onClose={close} width="max-w-2xl">
      <div className="sticky top-0 z-10 space-y-2 border-b border-line bg-raised p-3">
        <input
          autoFocus
          data-autofocus
          className="field !h-9"
          placeholder="Search symbol or name, e.g. XAUUSD or gold"
          aria-label="Search markets"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setIndex(0); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              const next = Math.max(0, Math.min(results.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1)));
              setIndex(next);
              document.getElementById(`result-${next}`)?.scrollIntoView({ block: 'nearest' });
            }
            if (e.key === 'Enter' && results[index]) choose(results[index]);
          }}
        />
        <div role="tablist" aria-label="Broker" className="flex gap-1 overflow-x-auto">
          {(['all', ...SOURCE_ORDER] as const).map((id) => (
            <button key={id} type="button" role="tab" aria-selected={broker === id} className={chip(broker === id)}
              onClick={() => { setBroker(id); setIndex(0); safeStorage.setItem(BROKER_KEY, id); }}>
              {id === 'all' ? 'All brokers' : SOURCE_NAMES[id]}
            </button>
          ))}
        </div>
        <div role="tablist" aria-label="Market category" className="flex gap-1 overflow-x-auto">
          {CATEGORIES.map((c) => (
            <button key={c} type="button" role="tab" aria-selected={category === c}
              onClick={() => { setCategory(c); setIndex(0); }}
              className={`touch-target shrink-0 rounded px-2.5 py-1 text-xs ${category === c ? 'bg-accent-soft text-accent' : 'text-mute hover:bg-hover'}`}>
              {c === 'all' ? 'All' : CATEGORY_LABELS[c]}
            </button>
          ))}
        </div>
      </div>
      <ul className="h-[50dvh] overflow-y-auto" aria-label="Markets">
        {results.map((s, i) => (
          <li key={s.id} id={`result-${i}`}>
            <button type="button" onClick={() => choose(s)} data-symbol={s.id}
              className={`flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-hover ${i === index ? 'bg-hover' : ''}`}>
              <span className="w-24 shrink-0 truncate font-semibold">{s.ticker}</span>
              <span className="min-w-0 flex-1 truncate text-mute">{s.name}</span>
              <span className="hidden shrink-0 text-[11px] text-mute sm:block">{CATEGORY_LABELS[s.category]}</span>
              <span className="flex w-24 shrink-0 justify-end"><BrokerBadge source={s.source} /></span>
              {adding && (watchlist.includes(s.id) ? <Check size={15} className="text-accent" aria-label="In watchlist" /> : <Plus size={15} aria-label="Add" />)}
            </button>
          </li>
        ))}
        {!results.length && (
          <li className="p-6 text-center text-mute">
            {remote.isFetching ? 'Searching…' : `No market matches “${query}”${broker === 'all' ? '' : ` at ${SOURCE_NAMES[broker]}`}.`}
          </li>
        )}
      </ul>
      <div role="status" className="space-y-0.5 border-t border-line px-4 py-2 text-[11px] text-mute">
        {remote.isError && <p className="text-down">The brokers’ market lists could not be read. Showing the built-in list.</p>}
        {problems.map((p) => <p key={p.id}>{p.message}</p>)}
        {current && current.total > current.markets.length && (
          <p>Showing {current.markets.length} of {current.total} matches. Type more to narrow them down.</p>
        )}
        {!problems.length && !remote.isError && !(current && current.total > current.markets.length) && (
          <p>{remote.isFetching ? 'Searching the brokers’ market lists…' : `${results.length} market${results.length === 1 ? '' : 's'}`}</p>
        )}
      </div>
    </Dialog>
  );
}
