'use client';

import { AlarmClock, CalendarDays, Info, List, X } from 'lucide-react';
import { AlertsPanel } from '@/components/alerts/AlertsPanel';
import { IconButton } from '@/components/ui/IconButton';
import { useWorkspace, type RightTab } from '@/store/workspace';
import { CalendarPanel } from './CalendarPanel';
import { ResizeHandle } from './ResizeHandle';
import { SymbolDetails } from './SymbolDetails';
import { Watchlist } from './Watchlist';

const TABS: Array<{ id: RightTab; label: string; icon: typeof List }> = [
  { id: 'watchlist', label: 'Watchlist', icon: List },
  { id: 'alerts', label: 'Alerts', icon: AlarmClock },
  { id: 'calendar', label: 'Economic calendar', icon: CalendarDays },
  { id: 'details', label: 'Symbol details', icon: Info },
];

/** Side panel and, on wider screens, the icon rail that switches between its views. */
export function RightSidebar() {
  const { rightOpen, rightTab, rightWidth } = useWorkspace((s) => s.panels);
  const setPanels = useWorkspace.getState().setPanels;
  const title = TABS.find((t) => t.id === rightTab)?.label ?? 'Watchlist';

  return (
    <>
      {rightOpen && (
        <aside
          aria-label="Market panel"
          style={{ '--panel-width': `${rightWidth}px` } as React.CSSProperties}
          className="fixed inset-y-0 right-0 z-30 flex w-[min(88vw,340px)] flex-col border-l border-line bg-panel shadow-2xl md:right-11 lg:relative lg:right-auto lg:z-auto lg:w-(--panel-width) lg:border-l-0 lg:shadow-none"
        >
          <ResizeHandle axis="x" value={rightWidth} min={240} max={520} onChange={(v) => setPanels({ rightWidth: v })} />
          <header className="flex shrink-0 items-center gap-1 border-b border-line p-1">
            {/* Narrow screens have no rail, so the views are switched here. */}
            <span className="flex gap-1 md:hidden">
              {TABS.map((t) => (
                <IconButton key={t.id} label={t.label} active={rightTab === t.id} onClick={() => setPanels({ rightTab: t.id })}>
                  <t.icon size={16} />
                </IconButton>
              ))}
            </span>
            <h2 className="min-w-0 flex-1 truncate px-2 font-semibold">{title}</h2>
            <IconButton label="Close panel" onClick={() => setPanels({ rightOpen: false })}><X size={15} /></IconButton>
          </header>
          {rightTab === 'watchlist' && <Watchlist />}
          {rightTab === 'details' && <SymbolDetails />}
          {rightTab === 'calendar' && <CalendarPanel />}
          {rightTab === 'alerts' && <div className="min-h-0 flex-1 overflow-y-auto"><AlertsPanel stacked /></div>}
        </aside>
      )}
      <nav aria-label="Side panels" className="hidden w-11 shrink-0 flex-col items-center gap-1 bg-panel py-1.5 md:flex">
        {TABS.map((t) => (
          <IconButton key={t.id} label={t.label} active={rightOpen && rightTab === t.id} className="!size-9"
            onClick={() => setPanels(rightOpen && rightTab === t.id ? { rightOpen: false } : { rightOpen: true, rightTab: t.id })}>
            <t.icon size={19} strokeWidth={1.75} />
          </IconButton>
        ))}
      </nav>
    </>
  );
}
