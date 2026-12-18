'use client';

import { ChevronsRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AwayState } from '@/chart/ChartController';
import { useRuntime } from '@/store/runtime';

/**
 * Appears at the bottom right of a chart, just inside the scales, once the view has been scrolled away from
 * the latest price. One tap slides back to the newest bars and keeps the zoom.
 */
export function LatestButton({ pane }: { pane: number }) {
  const view = useRuntime((s) => s.panes[pane]?.controller ?? null);
  const [state, setState] = useState<AwayState>({ away: false, right: 0, bottom: 0 });
  useEffect(() => view?.onAway(setState), [view]);
  if (!view || !state.away) return null;
  return (
    <button type="button" aria-label="Jump to the latest bar" data-tip="Jump to the latest bar" data-tip-side="left"
      onClick={() => view.scrollToLatest()}
      style={{ right: state.right + 10, bottom: state.bottom + 10 }}
      className="anim-fade absolute z-10 flex size-9 cursor-pointer items-center justify-center rounded-lg border border-line bg-raised/90 text-ink shadow-lg shadow-black/30 hover:bg-hover">
      <ChevronsRight size={20} strokeWidth={1.8} aria-hidden />
    </button>
  );
}
