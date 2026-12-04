'use client';

import { X } from 'lucide-react';
import { lazy, Suspense } from 'react';
import { useWorkspace, type PanelState } from '@/store/workspace';
import { AlertsPanel } from '@/components/alerts/AlertsPanel';
import { JournalPanel } from '@/components/journal/JournalPanel';
import { IconButton } from '@/components/ui/IconButton';
import { DataWindow } from './DataWindow';
import { ObjectTree } from './ObjectTree';
import { ResizeHandle } from './ResizeHandle';

// The code editor is large, so it loads only when first opened.
const ScriptEditor = lazy(() => import('@/components/script/ScriptEditor').then((m) => ({ default: m.ScriptEditor })));
const StrategyTester = lazy(() => import('@/components/script/StrategyTester').then((m) => ({ default: m.StrategyTester })));

type Tab = PanelState['bottomTab'];

const TABS: Array<{ id: Tab; label: string; tall?: boolean; content: () => React.ReactNode }> = [
  { id: 'editor', label: 'Script editor', tall: true, content: () => <ScriptEditor /> },
  { id: 'tester', label: 'Strategy tester', tall: true, content: () => <StrategyTester /> },
  { id: 'alerts', label: 'Alerts', content: () => <AlertsPanel /> },
  { id: 'journal', label: 'Trading journal', content: () => <JournalPanel /> },
  { id: 'data', label: 'Data window', content: () => <DataWindow /> },
  { id: 'objects', label: 'Object tree', content: () => <div className="flex h-full max-w-xl flex-col"><ObjectTree /></div> },
];

/** Height the editor and tester need to be usable. */
const TALL = 360;

export function openBottomTab(id: Tab) {
  const { panels, setPanels } = useWorkspace.getState();
  const tall = TABS.find((t) => t.id === id)?.tall;
  setPanels({ bottomOpen: true, bottomTab: id, ...(tall && panels.bottomHeight < TALL ? { bottomHeight: TALL } : {}) });
}

export function BottomPanel() {
  const { bottomOpen, bottomTab, bottomHeight } = useWorkspace((s) => s.panels);
  const setPanels = useWorkspace.getState().setPanels;
  if (!bottomOpen) return null;
  const tab = TABS.find((t) => t.id === bottomTab) ?? TABS[0];
  return (
    <section aria-label="Bottom panel" style={{ height: bottomHeight }} className="anim-rise relative flex max-h-[70dvh] shrink-0 flex-col bg-panel">
      <ResizeHandle axis="y" value={bottomHeight} min={110} max={700} onChange={(v) => setPanels({ bottomHeight: v })} />
      <header className="flex shrink-0 items-center gap-1 border-b border-line px-1">
        <div role="tablist" className="flex min-w-0 flex-1 overflow-x-auto">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab.id === t.id} onClick={() => openBottomTab(t.id)}
              className={`touch-target shrink-0 border-b-2 px-3.5 py-2 text-sm ${tab.id === t.id ? 'border-accent text-accent' : 'border-transparent text-mute'}`}>
              {t.label}
            </button>
          ))}
        </div>
        <IconButton label="Close bottom panel" onClick={() => setPanels({ bottomOpen: false })}><X size={19} /></IconButton>
      </header>
      <div key={tab.id} className="anim-fade min-h-0 flex-1 overflow-auto">
        <Suspense fallback={<p className="p-3 text-mute">Loading…</p>}>{tab.content()}</Suspense>
      </div>
    </section>
  );
}
