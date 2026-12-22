'use client';

import { AlarmClock, CalendarDays, Info, Layers, List, Newspaper, ScanEye, X } from 'lucide-react';
import { useEffect } from 'react';
import { AnalystPanel } from '@/components/analyst/AnalystPanel';
import { AlertsPanel } from '@/components/alerts/AlertsPanel';
import { NewsPanel } from '@/components/news/NewsPanel';
import { IconButton } from '@/components/ui/IconButton';
import { useReplay } from '@/store/replay';
import { useRuntime } from '@/store/runtime';
import { useWorkspace, type RightTab } from '@/store/workspace';
import { CalendarPanel } from './CalendarPanel';
import { ObjectsPanel } from './ObjectsPanel';
import { ResizeHandle } from './ResizeHandle';
import { SymbolDetails } from './SymbolDetails';
import { useRightPanel } from './useRightPanel';
import { Watchlist } from './Watchlist';

const TABS: Array<{ id: RightTab; label: string; icon: typeof List }> = [
  { id: 'watchlist', label: 'Watchlist', icon: List },
  { id: 'alerts', label: 'Alerts', icon: AlarmClock },
  { id: 'objects', label: 'Object tree and data window', icon: Layers },
  { id: 'calendar', label: 'Economic calendar', icon: CalendarDays },
  { id: 'news', label: 'News', icon: Newspaper },
  { id: 'details', label: 'Symbol details', icon: Info },
  { id: 'analyst', label: 'Chart analyst', icon: ScanEye },
];

/** Side panel and, on wider screens, the icon rail that switches between its views. */
export function RightSidebar() {
  const rightWidth = useWorkspace((s) => s.panels.rightWidth);
  const { open: rightOpen, tab: rightTab, show, close } = useRightPanel();
  const setPanels = useWorkspace.getState().setPanels;
  const replaying = useReplay((s) => s.status !== 'off');
  // The next replay tucks the watchlist away again.
  useEffect(() => {
    if (!replaying) useRuntime.setState({ replayWatchlist: false });
  }, [replaying]);
  const title = TABS.find((t) => t.id === rightTab)?.label ?? 'Watchlist';

  return (
    <>
      {rightOpen && (
        <aside
          aria-label="Market panel"
          style={{ '--panel-width': `${rightWidth}px` } as React.CSSProperties}
          className="anim-slide fixed inset-y-0 right-0 z-30 flex w-[min(92vw,360px)] flex-col border-l border-line bg-panel shadow-2xl md:right-[56px] lg:relative lg:right-auto lg:z-auto lg:w-(--panel-width) lg:border-l-0 lg:shadow-none"
        >
          <ResizeHandle axis="x" value={rightWidth} min={260} max={560} onChange={(v) => setPanels({ rightWidth: v })} />
          {/* The watchlist and object tree have their own headers; beside the rail they need no second one. */}
          <header className={`flex shrink-0 items-center gap-1 border-b border-line p-1 ${rightTab === 'watchlist' || rightTab === 'objects' ? 'md:hidden' : ''}`}>
            {/* Narrow screens have no rail, so the views are switched here. */}
            <span className="flex gap-1 md:hidden">
              {TABS.map((t) => (
                <IconButton key={t.id} label={t.label} active={rightTab === t.id} onClick={() => show(t.id)}>
                  <t.icon size={20} strokeWidth={1.6} />
                </IconButton>
              ))}
            </span>
            {/* The lit icon names the view on a phone, where there is no room for the title. */}
            <h2 className="min-w-0 flex-1 truncate px-2 font-semibold max-md:sr-only">{title}</h2>
            <IconButton label="Close panel" onClick={close} className="ml-auto"><X size={19} /></IconButton>
          </header>
          {/* Keyed so each view fades in as the rail switches to it. */}
          <div key={rightTab} className="anim-fade flex min-h-0 flex-1 flex-col">
            {rightTab === 'watchlist' && <Watchlist />}
            {rightTab === 'details' && <SymbolDetails />}
            {rightTab === 'objects' && <ObjectsPanel />}
            {rightTab === 'calendar' && <CalendarPanel />}
            {rightTab === 'news' && <NewsPanel />}
            {rightTab === 'analyst' && <AnalystPanel />}
            {rightTab === 'alerts' && <div className="min-h-0 flex-1 overflow-y-auto"><AlertsPanel stacked /></div>}
          </div>
        </aside>
      )}
      <nav aria-label="Side panels" className="hidden w-[52px] shrink-0 flex-col items-center gap-1.5 bg-panel py-2 md:flex">
        {TABS.map((t) => (
          <IconButton key={t.id} label={t.label} tipSide="left" active={rightOpen && rightTab === t.id} className="!size-10 !rounded-md"
            onClick={() => (rightOpen && rightTab === t.id ? close() : show(t.id))}>
            <t.icon size={25} strokeWidth={1.4} />
          </IconButton>
        ))}
      </nav>
    </>
  );
}
