'use client';

import { useEffect, useState } from 'react';
import { restoreMarkets, useSavedMarkets } from '@/store/markets';
import { useRuntime } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';
import { AlertDialog } from '@/components/alerts/AlertDialog';
import { Toasts } from '@/components/alerts/Toasts';
import { useAlertMonitor } from '@/components/alerts/useAlertMonitor';
import { Screener } from '@/components/screener/Screener';
import { Tooltips } from '@/components/ui/Tooltips';
import { ScriptInputs } from '@/components/script/ScriptInputs';
import { BottomPanel } from './BottomPanel';
import { ChartArea } from './ChartArea';
import { ChartMenu } from './ChartMenu';
import { DrawingSettings } from './DrawingSettings';
import { DrawingToolbar } from './DrawingToolbar';
import { IndicatorDialog } from './IndicatorDialog';
import { IndicatorSettings } from './IndicatorSettings';
import { IntervalDialog } from './IntervalDialog';
import { RightSidebar } from './RightSidebar';
import { Splash } from './Splash';
import { SettingsDialog } from './SettingsDialog';
import { SeasonalsDialog } from '@/components/market/SeasonalsDialog';
import { ShortcutsDialog } from './ShortcutsDialog';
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
  const animations = useWorkspace((s) => s.animations);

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

  // Styles switch every transition off from this one attribute.
  useEffect(() => {
    document.documentElement.dataset.motion = animations ? 'on' : 'off';
  }, [animations]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => useWorkspace.getState().notify(null), 3500);
    return () => clearTimeout(timer);
  }, [notice]);

  useSavedMarkets(ready);
  useCloudSync(ready);
  useShortcuts();
  useAlertMonitor(ready);

  if (!ready) return <Splash />;

  return (
    <div id="terminal" className="flex h-dvh flex-col gap-1 overflow-hidden bg-base pb-[env(safe-area-inset-bottom)]">
      <TopBar />
      <div className="flex min-h-0 flex-1 flex-col-reverse gap-1 md:flex-row">
        <DrawingToolbar />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-1">
          <ChartArea />
          <BottomPanel />
        </div>
        <RightSidebar />
      </div>
      {(dialog === 'search' || dialog === 'watch-search') && <SymbolSearch />}
      {dialog === 'indicators' && <IndicatorDialog />}
      {dialog === 'settings' && <SettingsDialog />}
      {dialog === 'seasonals' && <SeasonalsDialog />}
      {editing && <IndicatorSettings key={editing} uid={editing} />}
      {editingDrawing && <DrawingSettings key={editingDrawing} id={editingDrawing} />}
      {editingScript && <ScriptInputs key={editingScript} uid={editingScript} />}
      {alertDraft && <AlertDialog key={alertDraft.id} draft={alertDraft} />}
      {dialog === 'screener' && <Screener />}
      {themePrompt && <ThemePrompt />}
      {dialog === 'shortcuts' && <ShortcutsDialog />}
      {dialog === 'interval' && <IntervalDialog />}
      <ChartMenu />
      <Tooltips />
      <Toasts />
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-14 z-50 flex justify-center px-4">
        {notice && <div key={notice} className="anim-drop rounded-lg border border-line bg-raised px-3.5 py-2 shadow-xl shadow-black/30">{notice}</div>}
      </div>
    </div>
  );
}
