'use client';

import { formatPrice } from '@/chart/format';
import { performance, seasons, yearRange, type PriceRange } from '@/lib/market/performance';
import { SOURCE_NAMES } from '@/lib/market/symbols';
import { useMarket } from '@/store/markets';
import { useReplay } from '@/store/replay';
import { useRuntime } from '@/store/runtime';
import { SeasonalsChart, signed } from './SeasonalsChart';
import { useDailyBars } from './useDailyBars';

const HEADING = 'mb-1.5 text-[13px] font-semibold';

/** Where the price sits between a low and a high. */
function Range({ label, range, price, precision }: { label: string; range: PriceRange; price: number; precision: number }) {
  const low = Math.min(range.low, price);
  const high = Math.max(range.high, price);
  const at = high > low ? ((price - low) / (high - low)) * 100 : 50;
  return (
    <div className="text-xs">
      <div className="flex justify-between gap-2 tabular-nums">
        <span>{formatPrice(low, precision)}</span>
        <span className="text-mute">{label}</span>
        <span>{formatPrice(high, precision)}</span>
      </div>
      <div className="relative mt-1 h-1 rounded-full bg-line">
        <span className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-panel bg-accent" style={{ left: `${at}%` }} />
      </div>
    </div>
  );
}

/** Performance, price ranges and seasonal paths of a market, from its daily bars. */
export function SymbolInsights({ symbol, price }: { symbol: string; price: number | null }) {
  const replaying = useReplay((s) => s.status !== 'off');
  // Today's figures would give away what happens after the replayed bar.
  if (replaying) return <p className="py-2 text-xs text-mute">Performance and seasonals are hidden during bar replay, so the future is not shown.</p>;
  return <Figures symbol={symbol} price={price} />;
}

function Figures({ symbol, price }: { symbol: string; price: number | null }) {
  const market = useMarket(symbol);
  const { bars, shift, isPending, error, refetch } = useDailyBars(symbol);
  if (isPending) return <p role="status" className="py-2 text-xs text-mute">Loading daily history…</p>;
  if (!bars.length) {
    return (
      <div className="py-2 text-xs">
        <p className="text-mute">Daily history is unavailable. {error instanceof Error ? error.message : ''}</p>
        <button type="button" className="btn mt-1.5 !h-7" onClick={() => void refetch()}>Try again</button>
      </div>
    );
  }
  const last = bars[bars.length - 1];
  const now = price ?? last.close;
  const year = yearRange(bars);
  const paths = seasons(bars, 3, shift);

  return (
    <div className="space-y-4 py-2">
      <section aria-label="Price ranges" className="space-y-2.5">
        <Range label="Day’s range" range={last} price={now} precision={market.precision} />
        {year && <Range label="52-week range" range={year} price={now} precision={market.precision} />}
      </section>
      <section aria-label="Performance">
        <h3 className={HEADING}>Performance</h3>
        <dl className="grid grid-cols-3 gap-1">
          {performance(bars, price, shift).map((p) => (
            <div key={p.id} data-tip={p.percent === null ? `Not enough history for ${p.label.toLowerCase()}` : p.label}
              className={`flex flex-col-reverse items-center rounded-md py-1.5 ${p.percent === null ? 'bg-hover' : p.percent >= 0 ? 'bg-up/12' : 'bg-down/12'}`}>
              <dt className="text-[11px] text-mute">{p.id}</dt>
              <dd className={`text-[13px] font-semibold tabular-nums ${p.percent === null ? 'text-mute' : p.percent >= 0 ? 'text-up' : 'text-down'}`}>
                {p.percent === null ? '—' : signed(p.percent)}
              </dd>
            </div>
          ))}
        </dl>
      </section>
      <section aria-label="Seasonals">
        <h3 className={HEADING}>Seasonals</h3>
        {paths.length ? (
          <>
            <SeasonalsChart seasons={paths} />
            <button type="button" className="btn mt-2 w-full justify-center !rounded-full" onClick={() => useRuntime.getState().open('seasonals')}>
              More seasonals
            </button>
          </>
        ) : <p className="text-xs text-mute">Not enough history for a full year.</p>}
      </section>
      <p className="text-[11px] text-mute">Worked out from {SOURCE_NAMES[market.source]} daily bars.</p>
    </div>
  );
}
