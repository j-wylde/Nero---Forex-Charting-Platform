'use client';

import { useQuery } from '@tanstack/react-query';
import { formatPrice } from '@/chart/format';
import { fetchQuotes } from '@/lib/feed/api';
import { marketState } from '@/lib/market/sessions';
import { CATEGORY_LABELS, listingsFor, SOURCE_NAMES } from '@/lib/market/symbols';
import { SymbolInsights } from '@/components/market/SymbolInsights';
import { rememberMarkets, useMarket } from '@/store/markets';
import { useReplay } from '@/store/replay';
import { useWorkspace } from '@/store/workspace';
import { BrokerBadge } from './BrokerBadge';

export function SymbolDetails() {
  const symbol = useWorkspace((s) => s.chart.symbol);
  const market = useMarket(symbol);
  const replaying = useReplay((s) => s.status !== 'off');
  const quotes = useQuery({ queryKey: ['quotes', [symbol]], queryFn: () => fetchQuotes([symbol]), refetchInterval: 5000 });
  const quote = quotes.data?.[0];
  const state = marketState(market.category, quotes.dataUpdatedAt / 1000 || 0);
  const fmt = (v: number | null | undefined) => (v == null ? '—' : formatPrice(v, market.precision));
  const pct = quote?.changePercent;
  const elsewhere = listingsFor(market.ticker).filter((s) => s.source !== market.source);
  const rows: Array<[string, string]> = [
    ['Bid', fmt(quote?.bid)],
    ['Ask', fmt(quote?.ask)],
    ['Spread', quote?.bid != null && quote.ask != null ? fmt(quote.ask - quote.bid) : '—'],
    ['Market', !quotes.dataUpdatedAt || state === 'unknown' ? 'Check the live feed' : state === 'open' ? 'Open (regular hours)' : 'Closed'],
    ['Category', CATEGORY_LABELS[market.category]],
    ['Broker', SOURCE_NAMES[market.source]],
    ['Broker’s code', market.code],
  ];

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3">
      <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold">{market.ticker}<BrokerBadge source={market.source} /></h2>
      <p className="text-mute">{market.name}</p>
      {replaying && <p role="status" className="mt-2 text-accent">These are live prices, not replay prices.</p>}
      <p className="mt-3 text-2xl font-semibold">{fmt(quote?.price)}</p>
      {pct != null && (
        <p className={pct >= 0 ? 'text-up' : 'text-down'}>
          {pct >= 0 ? '+' : ''}{fmt(quote?.change)} ({pct.toFixed(2)}%)
        </p>
      )}
      {(quote?.error || quotes.isError) && <p className="mt-1 text-down">{quote?.error ?? 'Quote unavailable'}</p>}
      <dl className="mt-3 divide-y divide-line border-y border-line">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3 py-1.5">
            <dt className="text-mute">{label}</dt>
            <dd className="text-right">{value}</dd>
          </div>
        ))}
      </dl>
      {elsewhere.length > 0 && (
        <div className="mt-3">
          <h3 className="mb-1.5 text-[11px] font-medium text-mute">Same market at another broker</h3>
          <div className="flex flex-wrap gap-1.5">
            {elsewhere.map((other) => (
              <button key={other.id} type="button" className="btn !h-7"
                onClick={() => { rememberMarkets([other]); useWorkspace.getState().setSymbol(other.id); }}>
                Open on {SOURCE_NAMES[other.source]}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="mt-3 border-t border-line pt-1">
        <SymbolInsights symbol={symbol} price={quote?.price ?? null} />
      </div>
      {market.note && <p className="mt-3 text-mute">{market.note}</p>}
      {market.category !== 'crypto' && market.category !== 'synthetics' && (
        <p className="mt-2 text-mute">Exchange holidays are not modelled. Forex volume is the broker’s tick count.</p>
      )}
    </div>
  );
}
