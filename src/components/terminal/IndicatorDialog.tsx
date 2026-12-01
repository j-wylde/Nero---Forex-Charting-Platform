'use client';

import { useState } from 'react';
import { searchIndicators } from '@/lib/indicators/registry';
import type { IndicatorCategory } from '@/lib/indicators/types';
import { useRuntime } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';
import { Dialog } from '@/components/ui/Dialog';

const CATEGORIES: IndicatorCategory[] = ['Trend', 'Momentum', 'Volatility', 'Volume', 'ICT & price action'];

export function IndicatorDialog() {
  const [query, setQuery] = useState('');
  const active = useWorkspace((s) => s.chart.indicators);
  const matches = searchIndicators(query);
  // Grouped by category when browsing; ranked by relevance when searching.
  const groups = query.trim()
    ? [{ title: 'Results', list: matches }]
    : CATEGORIES.map((title) => ({ title, list: matches.filter((d) => d.category === title) }));

  return (
    <Dialog title="Indicators" onClose={() => useRuntime.getState().open(null)}>
      <div className="sticky top-0 border-b border-line bg-raised p-3">
        <input autoFocus data-autofocus className="field !h-9" aria-label="Search indicators" placeholder="Search, e.g. RSI, TDI, fair value gap"
          value={query} onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && matches[0] && useWorkspace.getState().addIndicator(matches[0].id)} />
      </div>
      <div className="h-[52dvh] pb-2">
        {groups.map(({ title, list }) => {
          if (!list.length) return null;
          return (
            <section key={title}>
              <h3 className="px-4 pt-3 pb-1 text-[11px] font-medium text-mute">{title}</h3>
              {list.map((d) => {
                const count = active.filter((i) => i.type === d.id).length;
                return (
                  <button key={d.id} type="button" onClick={() => useWorkspace.getState().addIndicator(d.id)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-1.5 text-left hover:bg-hover">
                    <span>
                      {d.name}
                      {d.description && <span className="block text-[11px] text-mute">{d.description}</span>}
                    </span>
                    {count > 0 && <span className="shrink-0 text-[11px] text-accent">{count} on chart</span>}
                  </button>
                );
              })}
            </section>
          );
        })}
        {!matches.length && <p className="p-6 text-center text-mute">No indicator matches “{query}”.</p>}
      </div>
    </Dialog>
  );
}
