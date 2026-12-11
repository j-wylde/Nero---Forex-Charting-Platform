'use client';

import { ChevronDown, ChevronUp, Eye, EyeOff, Settings2, X } from 'lucide-react';
import { useState } from 'react';
import { formatCompact, formatPrice } from '@/chart/format';
import { CHART_TYPES, isSynthetic } from '@/lib/charttypes/transforms';
import { getIndicator, instanceLabel } from '@/lib/indicators/registry';
import { listingsFor, SOURCE_NAMES, type MarketSymbol } from '@/lib/market/symbols';
import { requireTimeframe, timeframeLabel } from '@/lib/market/timeframes';
import { rememberMarkets, useMarket } from '@/store/markets';
import { EMPTY_PANE, useRuntime } from '@/store/runtime';
import { paneDocument, useWorkspace } from '@/store/workspace';
import { SymbolIcon } from '@/components/icons/SymbolIcon';
import { Menu, MenuItem, MenuLabel } from '@/components/ui/Menu';
import { BROKER_DOT } from './BrokerBadge';
import { StatusBadge } from './StatusBadge';

const openMarket = (market: MarketSymbol) => {
  rememberMarkets([market]);
  useWorkspace.getState().setSymbol(market.id);
};

/** The broker's name, which switches the chart to the same market elsewhere. */
function BrokerSwitch({ market }: { market: MarketSymbol }) {
  const listings = listingsFor(market.ticker);
  const label = (
    <>
      <span aria-hidden className={`size-1.5 rounded-full ${BROKER_DOT[market.source]}`} />
      {SOURCE_NAMES[market.source]}
    </>
  );
  if (listings.length < 2) return <span className="inline-flex items-center gap-1 text-mute">{label}</span>;
  return (
    <span className="pointer-events-auto">
      <Menu width={220}
        trigger={(open, toggle) => (
          <button type="button" aria-expanded={open} onClick={toggle} title="Choose the broker for this market"
            className="inline-flex items-center gap-1 rounded px-1 text-mute hover:bg-hover hover:text-ink">
            {label}<ChevronDown size={14} />
          </button>
        )}>
        {(close) => (
          <>
            <MenuLabel>{market.ticker} at</MenuLabel>
            {listings.map((other) => (
              <MenuItem key={other.id} active={other.id === market.id} hint={other.code}
                onClick={() => { openMarket(other); close(); }}>
                {SOURCE_NAMES[other.source]}
              </MenuItem>
            ))}
          </>
        )}
      </Menu>
    </span>
  );
}

/** Says where a broker's history ends when that is soon, and where there is more. */
function HistoryNote({ pane, market, timeframe }: { pane: number; market: MarketSymbol; timeframe: string }) {
  const { hasMore, since, source } = useRuntime((s) => (s.panes[pane] ?? EMPTY_PANE).feed);
  const { unit } = requireTimeframe(timeframe);
  if (source !== 'deriv' || hasMore !== false || !since || !['D', 'W', 'M'].includes(unit)) return null;
  const other = listingsFor(market.ticker).find((s) => s.source === 'capital' || s.source === 'binance');
  return (
    <span className="pointer-events-auto flex flex-wrap items-center gap-1.5 text-[11px] text-mute">
      Deriv’s history for this market starts {new Date(since * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}.
      {other && (
        <button type="button" className="text-accent underline" onClick={() => openMarket(other)}>
          Open on {SOURCE_NAMES[other.source]}
        </button>
      )}
    </span>
  );
}

export function Legend({ pane }: { pane: number }) {
  const { symbol, timeframe, chartType, indicators, scripts, settings } = useWorkspace((s) => paneDocument(s, pane));
  const library = useWorkspace((s) => s.scripts);
  const { legend, quote, scriptErrors } = useRuntime((s) => s.panes[pane] ?? EMPTY_PANE);
  const [collapsed, setCollapsed] = useState(false);
  const market = useMarket(symbol);
  const { candle, previousClose } = legend;
  const delta = candle && previousClose ? candle.close - previousClose : null;
  const tone = candle && candle.close >= candle.open ? 'text-up' : 'text-down';
  const note = CHART_TYPES.find((t) => t.id === chartType)?.note;
  const fmt = (v: number) => formatPrice(v, market.precision);
  const drawing = useWorkspace((s) => s.tool !== null);

  return (
    // While a drawing tool is picked, clicks pass through the legend to the chart.
    <div className={`pointer-events-none absolute top-2 right-20 left-2.5 z-10 flex flex-col items-start gap-1 text-[13px] ${drawing ? '[&_*]:!pointer-events-none' : ''}`}>
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
        <span className="flex items-center gap-2">
          <SymbolIcon market={market} />
          <h1 className="flex flex-wrap items-center gap-x-1.5 text-[15px] font-semibold">
            {market.name} · {timeframeLabel(timeframe)}
          </h1>
        </span>
        <BrokerSwitch market={market} />
        <StatusBadge pane={pane} />
        {candle && (
          <span data-testid="ohlc" className="flex flex-wrap gap-x-2">
            {(['open', 'high', 'low', 'close'] as const).map((k) => (
              <span key={k} className="text-mute">
                {k[0].toUpperCase()}<span className={tone}>{fmt(candle[k])}</span>
              </span>
            ))}
            {delta !== null && previousClose && (
              <span className={delta >= 0 ? 'text-up' : 'text-down'}>
                {delta >= 0 ? '+' : ''}{fmt(delta)} ({delta >= 0 ? '+' : ''}{((delta / previousClose) * 100).toFixed(2)}%)
              </span>
            )}
          </span>
        )}
      </div>
      {quote.bid !== null && quote.ask !== null && settings.bidAskBox !== false && (
        <div className="my-0.5 flex items-center gap-1 text-[11px]" aria-label="Current prices">
          <span className="flex min-w-20 flex-col items-center rounded border border-down/60 bg-panel/90 px-2 leading-tight text-down">
            <span className="text-[13px] font-semibold tabular-nums">{fmt(quote.bid)}</span>
            <span className="text-[10px]">Bid</span>
          </span>
          <span className="rounded border border-line bg-panel/90 px-1 text-mute tabular-nums" title="Spread (ask minus bid)">
            {fmt(quote.ask - quote.bid)}
          </span>
          <span className="flex min-w-20 flex-col items-center rounded border border-accent/60 bg-panel/90 px-2 leading-tight text-accent">
            <span className="text-[13px] font-semibold tabular-nums">{fmt(quote.ask)}</span>
            <span className="text-[10px]">Ask</span>
          </span>
          <button type="button" aria-label="Hide bid and ask prices" data-tip="Hide bid and ask. Turn them back on in Chart settings"
            className="pointer-events-auto cursor-pointer rounded p-1 text-mute hover:text-ink"
            onClick={() => useWorkspace.getState().setSettings({ bidAskBox: false })}>
            <X size={14} />
          </button>
        </div>
      )}
      <HistoryNote pane={pane} market={market} timeframe={timeframe} />
      {note && <span className="text-[11px] text-mute">{note}</span>}
      {!collapsed &&
        indicators.map((instance) => {
          const def = getIndicator(instance.type);
          const values = legend.indicators[instance.uid] ?? [];
          return (
            <div key={instance.uid} className="group pointer-events-auto flex min-h-6 max-w-full items-center gap-2 rounded bg-panel/80 pr-1 hover:bg-hover">
              <span className={instance.hidden ? 'text-mute line-through' : ''}>{instanceLabel(instance)}</span>
              {def?.timeBased && isSynthetic(chartType) && <span className="text-mute">not drawn on this chart type</span>}
              {!instance.hidden &&
                values.filter((v) => Number.isFinite(v.value)).map((v) => (
                  <span key={v.key} title={v.label} style={{ color: v.color }}>
                    {def?.pane === 'overlay' && !def.volumeScale ? fmt(v.value) : formatCompact(v.value)}
                  </span>
                ))}
              <span className="flex text-mute opacity-0 group-hover:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100">
                <button type="button" className="p-1 hover:text-ink" aria-label={`${instance.hidden ? 'Show' : 'Hide'} ${instanceLabel(instance)}`}
                  onClick={() => useWorkspace.getState().updateIndicator(instance.uid, { hidden: !instance.hidden })}>
                  {instance.hidden ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
                <button type="button" className="p-1 hover:text-ink" aria-label={`Settings for ${instanceLabel(instance)}`}
                  onClick={() => useRuntime.setState({ editingIndicator: instance.uid })}>
                  <Settings2 size={16} />
                </button>
                <button type="button" className="p-1 hover:text-down" aria-label={`Remove ${instanceLabel(instance)}`}
                  onClick={() => useWorkspace.getState().removeIndicator(instance.uid)}>
                  <X size={16} />
                </button>
              </span>
            </div>
          );
        })}
      {!collapsed &&
        scripts.map((instance) => {
          const name = library.find((s) => s.id === instance.scriptId)?.name ?? 'Missing script';
          const error = scriptErrors[instance.uid];
          return (
            <div key={instance.uid} className="group pointer-events-auto flex min-h-6 max-w-full items-center gap-2 rounded bg-panel/80 pr-1 hover:bg-hover">
              <span className={instance.hidden ? 'text-mute line-through' : ''}>{name}</span>
              {error && !instance.hidden && <span role="alert" className="max-w-xs truncate text-down" title={error}>{error}</span>}
              <span className="flex text-mute opacity-0 group-hover:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100">
                <button type="button" className="p-1 hover:text-ink" aria-label={`${instance.hidden ? 'Show' : 'Hide'} ${name}`}
                  onClick={() => useWorkspace.getState().updateScriptInstance(instance.uid, { hidden: !instance.hidden })}>
                  {instance.hidden ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
                <button type="button" className="p-1 hover:text-ink" aria-label={`Settings for ${name}`}
                  onClick={() => useRuntime.setState({ editingScript: instance.uid })}>
                  <Settings2 size={16} />
                </button>
                <button type="button" className="p-1 hover:text-down" aria-label={`Remove ${name}`}
                  onClick={() => useWorkspace.getState().removeScriptInstance(instance.uid)}>
                  <X size={16} />
                </button>
              </span>
            </div>
          );
        })}
      {indicators.length + scripts.length > 0 && (
        <button type="button" className="pointer-events-auto rounded border border-line bg-panel/80 px-1 text-mute"
          aria-label={collapsed ? 'Show indicator list' : 'Collapse indicator list'} onClick={() => setCollapsed(!collapsed)}>
          {collapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
        </button>
      )}
    </div>
  );
}
