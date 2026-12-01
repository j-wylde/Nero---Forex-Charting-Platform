'use client';

import { getGrid } from '@/lib/layouts';
import { tickerOf } from '@/lib/market/symbols';
import { paneDocument, useWorkspace } from '@/store/workspace';
import { useMediaQuery } from '@/components/ui/useMediaQuery';
import { ChartPane } from './ChartPane';
import { FavoriteToolbar } from './FavoriteToolbar';
import { RangeBar } from './RangeBar';
import { ReplayBar } from './ReplayBar';

/** Switches between charts where the screen only has room for one. */
function PaneTabs({ count }: { count: number }) {
  const state = useWorkspace();
  return (
    <div role="tablist" aria-label="Charts" className="flex shrink-0 gap-1 overflow-x-auto border-b border-line px-1 py-1">
      {Array.from({ length: count }, (_, i) => {
        const doc = paneDocument(state, i);
        return (
          <button key={i} type="button" role="tab" aria-selected={state.multi.active === i} onClick={() => state.setActivePane(i)}
            className={`shrink-0 rounded px-2 py-1 text-xs ${state.multi.active === i ? 'bg-accent-soft text-accent' : 'text-mute'}`}>
            {tickerOf(doc.symbol)} {doc.timeframe}
          </button>
        );
      })}
    </div>
  );
}

export function ChartArea() {
  const gridId = useWorkspace((s) => s.multi.grid);
  const active = useWorkspace((s) => s.multi.active);
  const narrow = useMediaQuery('(max-width: 767px)');
  const grid = getGrid(gridId);
  const single = narrow || grid.count === 1;
  const shown = single ? [active] : Array.from({ length: grid.count }, (_, i) => i);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-panel">
      {narrow && grid.count > 1 && <PaneTabs count={grid.count} />}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          className="grid min-h-0 flex-1 gap-0.5 bg-base"
          style={{
            gridTemplateColumns: `repeat(${single ? 1 : grid.columns}, minmax(0, 1fr))`,
            gridTemplateRows: `repeat(${single ? 1 : grid.rows}, minmax(0, 1fr))`,
          }}
        >
          {shown.map((index) => (
            <div key={index} className="grid min-h-0 min-w-0" style={!single && grid.tallFirst && index === 0 ? { gridRow: 'span 2' } : undefined}>
              <ChartPane index={index} />
            </div>
          ))}
        </div>
        <FavoriteToolbar />
      </div>
      <ReplayBar />
      <RangeBar />
    </div>
  );
}
