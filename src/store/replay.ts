'use client';

import { create } from 'zustand';
import type { JournalEntry } from '@/lib/journal';
import type { Candle } from '@/lib/market/types';
import { validBracket, type Side } from '@/lib/trading/paper';
import {
  isOpen, MAX_ORDERS, openProfit, orderKind, practiceProfit, rewindLedger, settleLedger, toEntry,
  type Ledger, type PracticeOrder, type PracticeTrade,
} from '@/lib/trading/practice';
import { uid } from '@/lib/uid';
import { useWorkspace } from './workspace';

export interface OrderInput {
  side: Side;
  size: number;
  stop: number | null;
  target: number | null;
  /** Entry level. Omitted for an order at the market price. */
  price?: number;
  /** Position-tool drawing the levels came from. */
  drawing?: string;
}

interface ReplayState extends Ledger {
  status: 'off' | 'picking' | 'on';
  /** Replay time in UTC seconds: bars closed by then are visible. */
  now: number;
  playing: boolean;
  /** Milliseconds between bars while playing. */
  speed: number;
  /** The simulated open trade, always on one market. Derived from `trades`. */
  position: JournalEntry | null;
  /** Trades closed in this session. Derived from `trades`; also saved to the journal. */
  closed: JournalEntry[];

  pick(): void;
  start(now: number): void;
  /** Puts the replay away, with its practice account, and leaves it. Returns false if there is nothing to save. */
  saveAndExit(): boolean;
  /** Continues the saved replay on its market and timeframe. Returns false if none is saved. */
  resume(): boolean;
  exit(): void;
  /**
   * Opens a trade at the last close, or places a pending order when `order.price`
   * is away from it. Returns a reason when it is refused.
   */
  open(order: OrderInput, symbol: string, bar: Candle): string | null;
  close(price: number): void;
  cancelOrder(id: string): void;
  /** Applies newly revealed bars of the traded market to trades and pending orders. */
  settle(symbol: string, bars: Candle[], tfSeconds: number): void;
  /** Moves replay back in time, undoing everything that happened after `to`. */
  rewind(to: number): void;
  /** Starts a new practice account; an open trade and pending orders are dropped. */
  resetAccount(capital: number): void;
}

export const REPLAY_SPEEDS = [
  { ms: 2000, label: '0.5 bar/s' },
  { ms: 1000, label: '1 bar/s' },
  { ms: 400, label: '2.5 bars/s' },
  { ms: 200, label: '5 bars/s' },
  { ms: 80, label: '12 bars/s' },
];

const derive = (trades: PracticeTrade[]) => ({
  trades,
  position: trades.find(isOpen) ?? null,
  closed: trades.filter((t) => !isOpen(t)),
});

/** Realised balance of the current practice account. */
export function accountBalance(): number {
  const { journal, practice } = useWorkspace.getState();
  return practice.capital + practiceProfit(journal, practice.epoch);
}

/** Balance plus the open trade at `price`. */
export function accountEquity(price: number | null): number {
  const { position } = useReplay.getState();
  return accountBalance() + (position && price !== null ? openProfit(position, price) : 0);
}

export const useReplay = create<ReplayState>()((set, get) => {
  /** Journal entries follow closed trades; an open practice trade lives only in the session. */
  const journal = (closed: PracticeTrade[], gone: PracticeTrade[]) => {
    const workspace = useWorkspace.getState();
    gone.forEach((t) => workspace.removeJournal(t.id));
    closed.forEach((t) => workspace.saveJournal(toEntry(t)));
  };

  return {
    status: 'off',
    now: 0,
    playing: false,
    speed: 400,
    trades: [],
    orders: [],
    position: null,
    closed: [],

    pick: () => set({ status: 'picking', playing: false }),
    start: (now) => {
      // Choosing an earlier start is travelling back in time like any rewind.
      const back = rewindLedger(get(), now);
      set({ status: 'on', now, playing: false, orders: back.orders, ...derive(back.trades) });
      journal([], [...back.dropped, ...back.reopened]);
    },
    saveAndExit: () => {
      const { status, now, speed, trades, orders } = get();
      if (status !== 'on') return false;
      const { chart, setReplaySave } = useWorkspace.getState();
      setReplaySave({ symbol: chart.symbol, timeframe: chart.timeframe, now, speed, trades, orders, savedAt: Date.now() });
      set({ status: 'off', playing: false, orders: [], ...derive([]) });
      return true;
    },
    resume: () => {
      const { replaySave: save, setSymbol, setTimeframe } = useWorkspace.getState();
      if (!save) return false;
      // The chart goes back to the market the replay was saved on before replay starts there.
      setSymbol(save.symbol);
      setTimeframe(save.timeframe);
      set({ status: 'on', now: save.now, speed: save.speed, playing: false, orders: save.orders, ...derive(save.trades) });
      return true;
    },
    // An unfinished practice trade is discarded, never filled at a price the user did not see.
    exit: () => set({ status: 'off', playing: false, orders: [], ...derive([]) }),

    open: (order, symbol, bar) => {
      const { now, trades, orders } = get();
      if (!(order.size > 0) || !Number.isFinite(order.size)) return 'Enter a size above zero.';
      if (trades.some(isOpen)) return 'Close the open trade first.';
      const { practice } = useWorkspace.getState();
      if (accountEquity(bar.close) <= 0) return 'The practice account has no equity left. Reset it to continue.';
      const entry = order.price ?? bar.close;
      if (!validBracket(order, entry)) return 'Stop and target must be on the correct sides of the entry price.';
      const kind = orderKind(order.side, entry, bar.close);
      if (kind === 'market') {
        const trade: PracticeTrade = {
          id: uid(), symbol, side: order.side, size: order.size, stop: order.stop, target: order.target,
          openedAt: now, closedAt: null, entry: bar.close, exit: null,
          setup: 'Replay practice', notes: '', source: 'replay', epoch: practice.epoch,
          openedSeen: now, closedSeen: null, armedFrom: now,
        };
        set({ ...derive([trade, ...trades]) });
        return null;
      }
      if (orders.length >= MAX_ORDERS) return `At most ${MAX_ORDERS} pending orders.`;
      const pending: PracticeOrder = {
        id: uid(), symbol, side: order.side, size: order.size, kind, price: entry,
        stop: order.stop, target: order.target, placedAt: now, drawing: order.drawing,
      };
      set({ orders: [...orders, pending] });
      return null;
    },
    close: (price) => {
      const { trades, now } = get();
      const open = trades.find(isOpen);
      if (!open) return;
      const done: PracticeTrade = { ...open, exit: price, closedAt: now, closedSeen: now };
      set(derive(trades.map((t) => (t.id === done.id ? done : t))));
      journal([done], []);
    },
    cancelOrder: (id) => set((s) => ({ orders: s.orders.filter((o) => o.id !== id) })),
    settle: (symbol, bars, tfSeconds) => {
      const { epoch } = useWorkspace.getState().practice;
      const result = settleLedger(get(), symbol, bars, tfSeconds, epoch);
      if (!result.opened.length && !result.closed.length) return;
      set({ orders: result.orders, ...derive(result.trades) });
      journal(result.closed, []);
    },
    rewind: (to) => {
      const back = rewindLedger(get(), to);
      // One update, so the chart seeks to the same moment the account is put back to.
      set({ now: to, orders: back.orders, ...derive(back.trades) });
      journal([], [...back.dropped, ...back.reopened]);
    },
    resetAccount: (capital) => {
      useWorkspace.getState().resetPractice(capital);
      set({ orders: [], ...derive([]) });
    },
  };
});
