'use client';

import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { formatPrice } from '@/chart/format';
import { fetchQuotes } from '@/lib/feed/api';
import { marketState } from '@/lib/market/sessions';
import { CATEGORY_LABELS, SOURCE_NAMES } from '@/lib/market/symbols';
import { useMarket } from '@/store/markets';
import { useWorkspace } from '@/store/workspace';
import { SymbolIcon } from '@/components/icons/SymbolIcon';

/** The chart's market at a glance, under the watchlist. */
export function SymbolSummary() {
  const symbol = useWorkspace((s) => s.chart.symbol);
  const market = useMarket(symbol);
  // Shared with the details panel, so the price is only asked for once.
  const quotes = useQuery({ queryKey: ['quotes', [symbol]], queryFn: () => fetchQuotes([symbol]), refetchInterval: 5000 });
  const quote = quotes.data?.[0];
  const state = marketState(market.category, quotes.dataUpdatedAt / 1000 || 0);
  const { change, changePercent: pct } = quote ?? {};
  const tone = (pct ?? 0) >= 0 ? 'text-up' : 'text-down';

  return (
    <section aria-label="Selected market" className="hidden shrink-0 border-t border-line px-3 py-2.5 [@media(min-height:680px)]:block">
      <div className="flex items-center gap-2">
        <SymbolIcon market={market} size={26} />
        <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold">{market.ticker}</h2>
        <button type="button" onClick={() => useWorkspace.getState().setPanels({ rightTab: 'details' })}
          className="touch-target flex h-7 items-center rounded pr-1 pl-2 text-xs text-mute hover:bg-hover hover:text-ink">
          Details<ChevronRight size={15} />
        </button>
      </div>
      <p className="mt-0.5 truncate text-xs text-mute">{market.name} · {CATEGORY_LABELS[market.category]} · {SOURCE_NAMES[market.source]}</p>
      <p className="mt-1.5 flex flex-wrap items-baseline gap-x-2">
        <span data-testid="summary-price" className="text-2xl font-semibold">{quote?.price == null ? '—' : formatPrice(quote.price, market.precision)}</span>
        {change != null && pct != null && (
          <span className={`text-sm ${tone}`}>
            {change >= 0 ? '+' : '−'}{formatPrice(Math.abs(change), market.precision)} ({pct >= 0 ? '+' : '−'}{Math.abs(pct).toFixed(2)}%)
          </span>
        )}
      </p>
      <p className="mt-0.5 text-xs text-mute">
        {quote?.error ?? (quotes.isError ? 'Quote unavailable'
          : !quotes.dataUpdatedAt || state === 'unknown' ? 'Market hours: check the live feed'
          : state === 'open' ? 'Market open (regular hours)' : 'Market closed')}
      </p>
    </section>
  );
}
