'use client';

import { listingsFor, SOURCE_NAMES } from '@/lib/market/symbols';
import type { DataStatus, ProviderId } from '@/lib/market/types';
import { useMarket } from '@/store/markets';
import { EMPTY_PANE, useRuntime } from '@/store/runtime';
import { useReplay } from '@/store/replay';
import { paneDocument, useWorkspace } from '@/store/workspace';
import { CandleLoader } from './Splash';

const STATUS: Record<DataStatus, { label: string; color: string; help: string }> = {
  connecting: { label: 'Connecting', color: 'bg-mute', help: 'Loading history' },
  live: { label: 'Live', color: 'bg-up', help: 'Streaming from the provider' },
  polling: { label: 'Polled', color: 'bg-accent', help: 'Refreshed on a timer, so prices lag the market' },
  closed: { label: 'Market closed', color: 'bg-mute', help: 'Outside regular trading hours' },
  reconnecting: { label: 'Reconnecting', color: 'bg-accent', help: 'Live connection lost' },
  historical: { label: 'Not updating', color: 'bg-down', help: 'Showing the last data received' },
  unavailable: { label: 'Unavailable', color: 'bg-down', help: 'No data could be loaded' },
};

/** Always tells the user where prices come from and how fresh they are. */
export function StatusBadge({ pane }: { pane: number }) {
  const feed = useRuntime((s) => (s.panes[pane] ?? EMPTY_PANE).feed);
  const replaying = useReplay((s) => s.status === 'on');
  const status = replaying && feed.status === 'historical'
    ? { label: 'Replay', color: 'bg-accent', help: 'Historical bars revealed one at a time' }
    : STATUS[feed.status];
  const parts = [
    status.label,
    feed.status === 'polling' && feed.pollSeconds ? `every ${feed.pollSeconds}s` : null,
    feed.source ? `${SOURCE_NAMES[feed.source as ProviderId]} ${feed.sourceSymbol}` : null,
    feed.delaySeconds ? `${Math.round(feed.delaySeconds / 60)} min delayed` : null,
    feed.aggregatedFrom ? `built from ${feed.aggregatedFrom}` : null,
    feed.source === 'deriv' ? 'no volume' : null,
  ].filter(Boolean);
  return (
    <span data-testid="data-status" data-tip={feed.message ?? status.help}
      className="pointer-events-auto inline-flex items-center gap-1.5 rounded bg-hover/80 px-1.5 py-0.5 text-xs text-mute">
      <span aria-hidden className={`size-2 rounded-full ${status.color} ${feed.status === 'live' && !replaying ? 'live-dot' : ''}`} />
      {parts.join(' · ')}
    </span>
  );
}

export function StatusOverlay({ pane }: { pane: number }) {
  const feed = useRuntime((s) => (s.panes[pane] ?? EMPTY_PANE).feed);
  const symbol = useWorkspace((s) => paneDocument(s, pane).symbol);
  const market = useMarket(symbol);

  if (feed.status === 'connecting') {
    return (
      <div role="status" className="anim-fade pointer-events-none absolute inset-0 grid place-items-center">
        <CandleLoader label={`Loading ${market.ticker}`} />
      </div>
    );
  }
  if (feed.status === 'unavailable') {
    const elsewhere = listingsFor(market.ticker).filter((s) => s.source !== market.source);
    return (
      <div role="alert" className="absolute inset-0 z-10 grid place-items-center p-4">
        <div className="max-w-md rounded-md border border-line bg-raised p-4 text-center shadow-lg">
          <h2 className="mb-1 text-[15px] font-semibold">No data for {market.ticker} on {SOURCE_NAMES[market.source]}</h2>
          <p className="mb-3 break-words text-mute">{feed.message}</p>
          <div className="flex flex-wrap justify-center gap-2">
            {elsewhere.map((other) => (
              <button key={other.id} type="button" className="btn" onClick={() => useWorkspace.getState().setSymbol(other.id)}>
                Try {SOURCE_NAMES[other.source]}
              </button>
            ))}
            <button type="button" className="btn" onClick={() => useRuntime.getState().open('search')}>Choose another market</button>
            {symbol !== 'BINANCE:BTCUSD' && (
              <button type="button" className="btn btn-primary" onClick={() => useWorkspace.getState().setSymbol('BINANCE:BTCUSD')}>
                Open BTCUSD (no key needed)
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
  if (feed.message || feed.loadingOlder) {
    return (
      <div role="status" className="pointer-events-none absolute top-2 left-1/2 z-10 -translate-x-1/2 rounded border border-line bg-raised px-2 py-1 text-[11px] text-mute">
        {feed.message ?? 'Loading older bars…'}
      </div>
    );
  }
  return null;
}
