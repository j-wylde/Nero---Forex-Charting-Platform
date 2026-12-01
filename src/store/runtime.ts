'use client';

import { create } from 'zustand';
import type { ChartController, LegendData } from '@/chart/ChartController';
import type { ContextRequest } from '@/chart/DrawingLayer';
import type { Alert, AlertEvent } from '@/lib/alerts/model';
import type { FeedInfo } from '@/lib/feed/ChartFeed';
import type { RangeId } from '@/lib/market/ranges';
import type { SyncStatus } from '@/lib/persistence/sync';
import type { ReplaySession } from '@/lib/replay/session';
import { useWorkspace } from './workspace';

export type DialogName =
  | 'search' | 'watch-search' | 'indicators' | 'settings' | 'screener' | 'shortcuts' | 'interval' | 'seasonals' | null;

/** The right-click menu of a chart: where it was opened and what was there. */
export type ChartMenu = ContextRequest & { pane: number };

export type ViewGoal =
  | { kind: 'range'; id: RangeId; timeframe: string }
  | { kind: 'date'; time: number; timeframe: string };

/** Live state of one chart on screen. */
export interface PaneRuntime {
  feed: FeedInfo;
  /** `symbol|timeframe` of the bars the chart is showing; null until they arrive. */
  dataKey: string | null;
  legend: LegendData;
  quote: { bid: number | null; ask: number | null };
  controller: ChartController | null;
  replay: ReplaySession | null;
  /** Error text of scripts on this chart, by instance. */
  scriptErrors: Record<string, string>;
  /** A range or date the view should move to once its bars are loaded. */
  goal?: ViewGoal | null;
}

/** Transient screen state that is never saved. */
interface RuntimeState {
  panes: Array<PaneRuntime | undefined>;
  dialog: DialogName;
  dialogQuery: string;
  /** Watchlist section the symbol search adds to; undefined adds at the end. */
  watchSection: string | null | undefined;
  editingIndicator: string | null;
  /** Drawing whose settings dialog is open. */
  editingDrawing: string | null;
  drawingTab: 'style' | 'text';
  /** Script instance whose inputs are being edited. */
  editingScript: string | null;
  /** Alert being created or edited. */
  alertDraft: Alert | null;
  /** Asking whether the charts should follow an interface theme change. */
  themePrompt: boolean;
  /** Alert pop-ups waiting to be dismissed. */
  toasts: AlertEvent[];
  user: { id: string; email: string } | null;
  sync: { status: SyncStatus; message?: string } | null;
  hideDrawings: boolean;
  /** The next drag on a chart picks a range to zoom into. */
  zooming: boolean;
  chartMenu: ChartMenu | null;
  /** Which view the side panel's object tree tab shows. */
  objectsView: 'tree' | 'data';
  /** The watchlist was opened during this bar replay, so it stays. */
  replayWatchlist: boolean;
  /** Pushes unsaved changes before signing out. */
  flush: (() => Promise<void>) | null;
  open(dialog: DialogName, query?: string): void;
  setPane(index: number, patch: Partial<PaneRuntime>): void;
}

export const EMPTY_LEGEND: LegendData = { candle: null, previousClose: null, indicators: {} };

export const EMPTY_PANE: PaneRuntime = {
  feed: { status: 'connecting' },
  dataKey: null,
  legend: EMPTY_LEGEND,
  quote: { bid: null, ask: null },
  controller: null,
  replay: null,
  scriptErrors: {},
};

export const useRuntime = create<RuntimeState>()((set) => ({
  panes: [],
  dialog: null,
  dialogQuery: '',
  watchSection: undefined,
  editingIndicator: null,
  editingDrawing: null,
  drawingTab: 'style',
  editingScript: null,
  alertDraft: null,
  themePrompt: false,
  toasts: [],
  user: null,
  sync: null,
  hideDrawings: false,
  zooming: false,
  chartMenu: null,
  objectsView: 'tree',
  replayWatchlist: false,
  flush: null,
  open: (dialog, dialogQuery = '') => set({ dialog, dialogQuery, watchSection: undefined }),
  setPane: (index, patch) =>
    set((s) => {
      const panes = [...s.panes];
      panes[index] = { ...(panes[index] ?? EMPTY_PANE), ...patch };
      return { panes };
    }),
}));

/** State of the selected chart, for code outside React. */
export const activePane = (): PaneRuntime =>
  useRuntime.getState().panes[useWorkspace.getState().multi.active] ?? EMPTY_PANE;

export function useActivePane<T>(select: (pane: PaneRuntime) => T): T {
  const active = useWorkspace((s) => s.multi.active);
  return useRuntime((s) => select(s.panes[active] ?? EMPTY_PANE));
}
