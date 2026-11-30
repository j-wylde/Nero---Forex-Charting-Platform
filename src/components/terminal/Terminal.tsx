'use client';

import { useEffect, useState } from 'react';
import { restoreMarkets, useSavedMarkets } from '@/store/markets';
import { useRuntime } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';
import { AlertDialog } from '@/components/alerts/AlertDialog';
import { Toasts } from '@/components/alerts/Toasts';
import { useAlertMonitor } from '@/components/alerts/useAlertMonitor';
import { Screener } from '@/components/screener/Screener';
import { ScriptInputs } from '@/components/script/ScriptInputs';
import { BottomPanel } from './BottomPanel';
import { ChartArea } from './ChartArea';
import { DrawingSettings } from './DrawingSettings';
import { DrawingToolbar } from './DrawingToolbar';
import { IndicatorDialog } from './IndicatorDialog';
import { IndicatorSettings } from './IndicatorSettings';
import { RightSidebar } from './RightSidebar';
import { SettingsDialog } from './SettingsDialog';
import { SymbolSearch } from './SymbolSearch';
import { ThemePrompt } from './ThemePrompt';
import { TopBar } from './TopBar';
import { useCloudSync } from './useCloudSync';
import { useShortcuts } from './useShortcuts';

export function Terminal() {
  const [ready, setReady] = useState(false);
  const theme = useWorkspace((s) => s.theme);
  const notice = useWorkspace((s) => s.notice);
  const dialog = useRuntime((s) => s.dialog);
  const editing = useRuntime((s) => s.editingIndicator);
  const editingDrawing = useRuntime((s) => s.editingDrawing);
  const editingScript = useRuntime((s) => s.editingScript);
  const alertDraft = useRuntime((s) => s.alertDraft);
  const themePrompt = useRuntime((s) => s.themePrompt);

  useEffect(() => {
    // On narrow screens the panels start closed so the chart gets the room.
    const firstVisit = (() => {
      try { return localStorage.getItem('forexcharts.workspace') === null; } catch { return true; }
    })();
    void restoreMarkets().then(() => useWorkspace.persist.rehydrate()).then(() => {
      if (firstVisit && window.innerWidth < 1024) useWorkspace.getState().setPanels({ rightOpen: false });
      setReady(true);
    });
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => useWorkspace.getState().notify(null), 3500);
    return () => clearTimeout(timer);
  }, [notice]);

  useSavedMarkets(ready);
  useCloudSync(ready);
  useShortcuts();
  useAlertMonitor(ready);

  if (!ready) return <div className="grid h-dvh place-items-center text-mute">Loading workspace…</div>;

  return (
    <div id="terminal" className="flex h-dvh flex-col gap-0.5 overflow-hidden bg-base pb-[env(safe-area-inset-bottom)]">
      <TopBar />
      <div className="flex min-h-0 flex-1 flex-col-reverse gap-0.5 md:flex-row">
        <DrawingToolbar />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-0.5">
          <ChartArea />
          <BottomPanel />
        </div>
        <RightSidebar />
      </div>
      {(dialog === 'search' || dialog === 'watch-search') && <SymbolSearch />}
      {dialog === 'indicators' && <IndicatorDialog />}
      {dialog === 'settings' && <SettingsDialog />}
      {editing && <IndicatorSettings key={editing} uid={editing} />}
      {editingDrawing && <DrawingSettings key={editingDrawing} id={editingDrawing} />}
      {editingScript && <ScriptInputs key={editingScript} uid={editingScript} />}
      {alertDraft && <AlertDialog key={alertDraft.id} draft={alertDraft} />}
      {dialog === 'screener' && <Screener />}
      {themePrompt && <ThemePrompt />}
      <Toasts />
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-14 z-50 flex justify-center px-4">
        {notice && <div className="rounded-md border border-line bg-raised px-3 py-2 shadow-lg">{notice}</div>}
      </div>
    </div>
  );
}
