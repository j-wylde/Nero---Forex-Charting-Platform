'use client';

import { Dialog } from '@/components/ui/Dialog';
import { monthlyReturns, seasons } from '@/lib/market/performance';
import { SOURCE_NAMES } from '@/lib/market/symbols';
import { useMarket } from '@/store/markets';
import { useReplay } from '@/store/replay';
import { useRuntime } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';
import { SeasonalsChart } from './SeasonalsChart';
import { useDailyBars } from './useDailyBars';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const YEARS = 5;

function Body({ symbol }: { symbol: string }) {
  const market = useMarket(symbol);
  const { bars, shift, isPending, error } = useDailyBars(symbol);
  if (useReplay((s) => s.status !== 'off')) return <p className="p-4 text-mute">Seasonals are hidden during bar replay.</p>;
  if (isPending) return <p role="status" className="p-4 text-mute">Loading daily history…</p>;
  if (!bars.length) return <p role="alert" className="p-4 text-mute">Daily history is unavailable. {error instanceof Error ? error.message : ''}</p>;
  const paths = seasons(bars, YEARS, shift);
  const table = monthlyReturns(bars, YEARS, shift);

  return (
    <div className="space-y-4 p-4">
      {paths.length > 0 ? <SeasonalsChart seasons={paths} height={240} /> : <p className="text-mute">Not enough history for a full year.</p>}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[36rem] border-separate border-spacing-0.5 text-right text-xs tabular-nums">
          <caption className="pb-1 text-left text-[13px] font-semibold">Monthly change, %</caption>
          <thead>
            <tr className="text-mute">
              <th scope="col" className="text-left font-medium">Year</th>
              {MONTHS.map((m) => <th key={m} scope="col" className="px-1 font-medium">{m}</th>)}
            </tr>
          </thead>
          <tbody>
            {table.map((row) => (
              <tr key={row.year}>
                <th scope="row" className="pr-2 text-left font-medium">{row.year}</th>
                {row.months.map((v, i) => (
                  <td key={MONTHS[i]} className={`rounded px-1 py-1.5 ${v === null ? 'text-mute' : v >= 0 ? 'bg-up/15 text-up' : 'bg-down/15 text-down'}`}>
                    {v === null ? '—' : `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}`}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-mute">
        Worked out from {SOURCE_NAMES[market.source]} daily bars; the newest month is still in progress. Years or months without enough history are left empty.
        Past seasonal patterns do not predict future prices.
      </p>
    </div>
  );
}

export function SeasonalsDialog() {
  const symbol = useWorkspace((s) => s.chart.symbol);
  const market = useMarket(symbol);
  return (
    <Dialog title={`${market.ticker} seasonals`} onClose={() => useRuntime.getState().open(null)} width="max-w-3xl">
      <Body symbol={symbol} />
    </Dialog>
  );
}
