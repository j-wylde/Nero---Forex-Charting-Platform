'use client';

import { ChevronRight } from 'lucide-react';
import { timeAgo } from '@/lib/news/feed';
import { useNewsView } from '@/store/news';
import { useWorkspace } from '@/store/workspace';
import { useClock, useNews } from './useNews';

/** The newest headlines about the chart's market, in the panel under the watchlist. */
export function NewsCard({ symbol }: { symbol: string }) {
  const { data, isPending, isError, replaying, refetch } = useNews(symbol);
  const now = useClock();
  if (replaying) return null;
  const items = data?.items.slice(0, 3) ?? [];
  const show = (id?: (typeof items)[number]) => {
    if (id) useNewsView.getState().open(id);
    else useNewsView.getState().close();
    useWorkspace.getState().setPanels({ rightOpen: true, rightTab: 'news' });
  };

  return (
    <section aria-label="Market news" className="py-2">
      <div className="mb-1 flex items-center">
        <h3 className="flex-1 text-[13px] font-semibold">News</h3>
        <button type="button" onClick={() => show()}
          className="touch-target flex h-6 items-center rounded pr-0.5 pl-1.5 text-xs text-mute hover:bg-hover hover:text-ink">
          More news<ChevronRight size={14} />
        </button>
      </div>
      {isPending ? (
        <p role="status" className="py-1 text-xs text-mute">Loading news…</p>
      ) : isError ? (
        <p className="py-1 text-xs text-mute">
          News is unavailable. <button type="button" className="text-accent hover:underline" onClick={() => void refetch()}>Try again</button>
        </p>
      ) : items.length === 0 ? (
        <p className="py-1 text-xs text-mute">No recent stories for this market.</p>
      ) : (
        <ul className="divide-y divide-line">
          {items.map((n) => (
            <li key={n.id}>
              <button type="button" onClick={() => show(n)} className="block w-full rounded py-1.5 text-left hover:bg-hover">
                <span className="line-clamp-2 text-[13px] leading-snug">{n.headline}</span>
                <span className="mt-0.5 block truncate text-[11px] text-mute">{timeAgo(n.time, now)} · {n.source}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
