'use client';

import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatPrice } from '@/chart/format';
import { fetchQuotes } from '@/lib/feed/api';
import { marketState } from '@/lib/market/sessions';
import { CATEGORY_LABELS, SOURCE_NAMES } from '@/lib/market/symbols';
import { useMarket } from '@/store/markets';
import { DETAILS_HEIGHT, useWorkspace } from '@/store/workspace';
import { SymbolIcon } from '@/components/icons/SymbolIcon';
import { SymbolInsights } from '@/components/market/SymbolInsights';
import { NewsCard } from '@/components/news/NewsCard';
import { ResizeHandle } from './ResizeHandle';

/** Room the watchlist above always keeps. */
const LIST_ROOM = 170;

/**
 * The chart's market under the watchlist. Dragging its top edge up shows more:
 * ranges, performance and seasonals.
 */
export function SymbolSummary() {
  const symbol = useWorkspace((s) => s.chart.symbol);
  const wanted = useWorkspace((s) => s.panels.detailsHeight);
  const market = useMarket(symbol);
  // Shared with the details panel, so the price is only asked for once.
  const quotes = useQuery({ queryKey: ['quotes', [symbol]], queryFn: () => fetchQuotes([symbol]), refetchInterval: 5000 });
  const quote = quotes.data?.[0];
  const state = marketState(market.category, quotes.dataUpdatedAt / 1000 || 0);
  const { change, changePercent: pct } = quote ?? {};
  const tone = (pct ?? 0) >= 0 ? 'text-up' : 'text-down';
  const section = useRef<HTMLElement>(null);
  const [max, setMax] = useState<number>(DETAILS_HEIGHT.max);

  useEffect(() => {
    const parent = section.current?.parentElement;
    if (!parent) return;
    const observer = new ResizeObserver(() => setMax(Math.max(DETAILS_HEIGHT.min, parent.clientHeight - LIST_ROOM)));
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);
  const height = Math.min(wanted, max);

  return (
    <section ref={section} aria-label="Selected market" style={{ height }}
      className="relative hidden shrink-0 flex-col border-t border-line [@media(min-height:680px)]:flex">
      <ResizeHandle axis="y" grip label="Resize market details" value={height} min={DETAILS_HEIGHT.min} max={max}
        onChange={(detailsHeight) => useWorkspace.getState().setPanels({ detailsHeight })} />
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pt-3 pb-2">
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
        <p className={`mt-0.5 flex items-center gap-1.5 text-xs ${!quote?.error && state === 'open' && quotes.dataUpdatedAt ? 'text-up' : 'text-mute'}`}>
          <span aria-hidden className="size-1.5 rounded-full bg-current" />
          {quote?.error ?? (quotes.isError ? 'Quote unavailable'
            : !quotes.dataUpdatedAt || state === 'unknown' ? 'Market hours: check the live feed'
            : state === 'open' ? 'Market open (regular hours)' : 'Market closed')}
        </p>
        <NewsCard symbol={symbol} />
        <SymbolInsights symbol={symbol} price={quote?.price ?? null} />
      </div>
    </section>
  );
}
