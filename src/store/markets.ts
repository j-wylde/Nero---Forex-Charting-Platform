'use client';

import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { fetchMarkets } from '@/lib/feed/api';
import {
  findSymbol, learntMarkets, marketsVersion, registerMarkets, subscribeMarkets, type MarketSymbol,
} from '@/lib/market/symbols';
import { onlySymbols } from '@/lib/watchlist';
import { safeStorage } from './storage';
import { useWorkspace, type WorkspaceState } from './workspace';

/**
 * Remembers the details of markets chosen from a broker's own list, so that
 * saved charts show the right name and price decimals as soon as they open.
 */

const KEY = 'forexcharts.markets';
const MAX_SAVED = 400;

export async function restoreMarkets(): Promise<void> {
  try {
    const saved = JSON.parse((await safeStorage.getItem(KEY)) ?? '[]');
    if (Array.isArray(saved)) registerMarkets(saved as MarketSymbol[]);
  } catch {
    // Unreadable: the details are fetched again.
  }
}

/** Keeps the details of a market the user picked. */
export function rememberMarkets(markets: readonly MarketSymbol[]) {
  registerMarkets(markets);
  void safeStorage.setItem(KEY, JSON.stringify(learntMarkets().slice(-MAX_SAVED)));
}

/** Asks the server about saved markets whose details are not known on this device. */
export async function resolvePending(ids: Iterable<string>): Promise<void> {
  const pending = [...new Set(ids)].filter((id) => findSymbol(id)?.pending);
  for (let i = 0; i < pending.length; i += 100) {
    try {
      rememberMarkets(await fetchMarkets(pending.slice(i, i + 100)));
    } catch {
      return;
    }
  }
}

/** The market for a saved id, updating when its details arrive. */
export function useMarket(id: string): MarketSymbol {
  const version = useSyncExternalStore(subscribeMarkets, marketsVersion, () => 0);
  // Memoised so that effects depending on the market do not restart on each render.
  return useMemo(() => findSymbol(id) ?? findSymbol('BINANCE:BTCUSD')!, [id, version]); // eslint-disable-line react-hooks/exhaustive-deps
}

const savedSymbols = (s: WorkspaceState) => [
  s.chart.symbol,
  ...s.multi.panes.map((p) => p.symbol),
  ...s.watchlists.flatMap((w) => onlySymbols(w.symbols)),
  ...s.alerts.map((a) => a.symbol),
  ...s.journal.map((e) => e.symbol),
];

/** Fills in details for saved markets, e.g. after signing in on a new device. */
export function useSavedMarkets(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    let asked = '';
    const check = (state: WorkspaceState) => {
      const pending = [...new Set(savedSymbols(state))].filter((id) => findSymbol(id)?.pending).sort();
      // Each unknown set is asked about once, so an unlisted market is not retried forever.
      if (!pending.length || pending.join() === asked) return;
      asked = pending.join();
      void resolvePending(pending);
    };
    check(useWorkspace.getState());
    return useWorkspace.subscribe(check);
  }, [ready]);
}

export function useMarketsVersion(): number {
  return useSyncExternalStore(subscribeMarkets, marketsVersion, () => 0);
}
