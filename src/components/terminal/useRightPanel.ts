'use client';

import { useReplay } from '@/store/replay';
import { useRuntime } from '@/store/runtime';
import { useWorkspace, type RightTab } from '@/store/workspace';

/**
 * The side panel as shown. Bar replay tucks the watchlist away to give the
 * chart the room; opening it again keeps it for the rest of that replay.
 */
export function useRightPanel() {
  const { rightOpen, rightTab } = useWorkspace((s) => s.panels);
  const replaying = useReplay((s) => s.status !== 'off');
  const wanted = useRuntime((s) => s.replayWatchlist);
  const tucked = replaying && rightTab === 'watchlist' && !wanted;
  const open = rightOpen && !tucked;
  const { setPanels } = useWorkspace.getState();

  const show = (tab: RightTab = rightTab) => {
    if (tab === 'watchlist') useRuntime.setState({ replayWatchlist: true });
    setPanels({ rightOpen: true, rightTab: tab });
  };
  const close = () => setPanels({ rightOpen: false });

  return { open, tab: rightTab, show, close };
}
