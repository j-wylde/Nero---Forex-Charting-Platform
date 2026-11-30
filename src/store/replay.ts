'use client';

import { create } from 'zustand';
import type { JournalEntry } from '@/lib/journal';
import type { Candle } from '@/lib/market/types';
import { checkExit, validBracket, type Side } from '@/lib/trading/paper';
import { uid } from '@/lib/uid';
import { useWorkspace } from './workspace';

export interface OrderInput {
  side: Side;
  size: number;
  stop: number | null;
  target: number | null;
}

interface ReplayState {
  status: 'off' | 'picking' | 'on';
  /** Replay time in UTC seconds: bars closed by then are visible. */
  now: number;
  playing: boolean;
  /** Milliseconds between bars while playing. */
  speed: number;
  /** The simulated open trade, always on one market. */
  position: JournalEntry | null;
  /** Trades closed in this session; also saved to the journal. */
  closed: JournalEntry[];

  pick(): void;
  start(now: number): void;
  exit(): void;
  open(order: OrderInput, symbol: string, bar: Candle): boolean;
  close(price: number): void;
  /** Applies newly revealed bars of the traded market to the open position. */
  settle(symbol: string, bars: Candle[]): void;
}

export const REPLAY_SPEEDS = [
  { ms: 2000, label: '0.5 bar/s' },
  { ms: 1000, label: '1 bar/s' },
  { ms: 400, label: '2.5 bars/s' },
  { ms: 200, label: '5 bars/s' },
  { ms: 80, label: '12 bars/s' },
];

export const useReplay = create<ReplayState>()((set, get) => {
  const finish = (price: number, at: number) => {
    const { position } = get();
    if (!position) return;
    const entry: JournalEntry = { ...position, exit: price, closedAt: at };
    set((s) => ({ position: null, closed: [entry, ...s.closed] }));
    useWorkspace.getState().saveJournal(entry);
  };

  return {
    status: 'off',
    now: 0,
    playing: false,
    speed: 400,
    position: null,
    closed: [],

    pick: () => set({ status: 'picking', playing: false }),
    start: (now) => set({ status: 'on', now, playing: false, position: null }),
    // An unfinished practice trade is discarded, never filled at a price the user did not see.
    exit: () => set({ status: 'off', playing: false, position: null, closed: [] }),

    open: (order, symbol, bar) => {
      if (get().position || !(order.size > 0) || !validBracket(order, bar.close)) return false;
      set({
        position: {
          id: uid(), symbol, side: order.side, size: order.size, stop: order.stop, target: order.target,
          openedAt: get().now, closedAt: null, entry: bar.close, exit: null,
          setup: 'Replay practice', notes: '', source: 'replay',
        },
      });
      return true;
    },
    close: (price) => finish(price, get().now),
    settle: (symbol, bars) => {
      for (const bar of bars) {
        const { position } = get();
        if (!position || position.symbol !== symbol || bar.time < position.openedAt) continue;
        const fill = checkExit(position, bar);
        if (fill) finish(fill.price, bar.time);
      }
    },
  };
});
