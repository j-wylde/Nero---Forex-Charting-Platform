'use client';

import { formatCompact, formatPrice, formatTime } from '@/chart/format';
import { instanceLabel } from '@/lib/indicators/registry';
import { timeframeLabel } from '@/lib/market/timeframes';
import { useMarket } from '@/store/markets';
import { useActivePane } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';

/**
 * Values of the bar under the crosshair, or of the latest bar. `stacked` keeps
 * one column, for the side panel; otherwise sections spread across the width.
 */
export function DataWindow({ stacked = false }: { stacked?: boolean }) {
  const { symbol, timeframe, indicators, settings } = useWorkspace((s) => s.chart);
  const legend = useActivePane((p) => p.legend);
  const market = useMarket(symbol);
  const c = legend.candle;
  if (!c) return <p className="p-3 text-mute">No bar data yet.</p>;
  const daily = /[DWM]$/.test(timeframe);
  const fmt = (v: number) => formatPrice(v, market.precision);
  const change = legend.previousClose ? c.close - legend.previousClose : null;
  const sign = change !== null && change >= 0 ? '+' : '';
  const cell = (key: string, label: string, value: string, color?: string) => (
    <div key={key} className="flex justify-between gap-3 border-b border-line/60 py-1">
      <dt className="text-mute">{label}</dt><dd className="tabular-nums" style={{ color }}>{value}</dd>
    </div>
  );
  return (
    <div aria-label="Data window values" className={`grid content-start gap-x-8 gap-y-3 p-3 text-[13px] ${stacked ? '' : 'sm:grid-cols-2 lg:grid-cols-4'}`}>
      <section>
        <h3 className="font-semibold">{market.ticker} · {timeframeLabel(timeframe)}</h3>
        <dl>
          {cell('time', 'Time', formatTime(c.time, settings.timezone, daily))}
          {cell('open', 'Open', fmt(c.open))}
          {cell('high', 'High', fmt(c.high))}
          {cell('low', 'Low', fmt(c.low))}
          {cell('close', 'Close', fmt(c.close))}
          {change !== null && legend.previousClose && cell('change', 'Change',
            `${sign}${fmt(change)} (${sign}${((change / legend.previousClose) * 100).toFixed(2)}%)`,
            change >= 0 ? 'var(--up)' : 'var(--down)')}
          {cell('volume', 'Volume', formatCompact(c.volume))}
        </dl>
      </section>
      {indicators.map((i) => {
        const values = legend.indicators[i.uid] ?? [];
        if (!values.length || i.hidden) return null;
        return (
          <section key={i.uid}>
            <h3 className="font-semibold">{instanceLabel(i)}</h3>
            <dl>
              {values.map((v) => cell(v.key, v.label,
                Number.isFinite(v.value) ? (Math.abs(v.value) < 1000 ? v.value.toFixed(market.precision > 3 ? 5 : 3) : formatCompact(v.value)) : '—', v.color))}
            </dl>
          </section>
        );
      })}
    </div>
  );
}
