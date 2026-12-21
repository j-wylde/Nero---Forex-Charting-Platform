'use client';

import { create } from 'zustand';
import type { JournalEntry } from '@/lib/journal';
import type { Candle } from '@/lib/market/types';
import { validBracket, type Side } from '@/lib/trading/paper';
import { cleanTitle, defaultTitle, sessionProfit, type ReplaySession } from '@/lib/replay/sessions';
import {
  fromEntry, isOpen, MAX_ORDERS, openProfit, orderKind, practiceProfit, rewindLedger, settleLedger, toEntry, withRange,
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
  /** The replay session being worked in, or null before one is started. */
  sessionId: string | null;
  /** Title typed in the start picker for the session about to begin. */
  title: string;
  /** Pending orders cancelled in this session without filling. */
  missed: number;

  /** Opens the start picker. A running session is saved first and left. */
  pick(): void;
  setTitle(title: string): void;
  /** Starts a new, titled session at replay time `now` on the chart's market and timeframe. */
  start(now: number): void;
  /** Writes the running session to the workspace so it can be resumed later. */
  save(): void;
  /** Continues a saved session: its market, time, practice account and trades. Returns false if it is gone. */
  resume(id: string): boolean;
  /** Saves the session and leaves replay. */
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

/** The session being worked in, as stored in the workspace. */
export function activeSession(): ReplaySession | null {
  const id = useReplay.getState().sessionId;
  return (id && useWorkspace.getState().replaySessions.find((s) => s.id === id)) || null;
}

/**
 * Realised balance of the practice account: that of the active session, which starts from
 * its own capital and counts only its own trades; outside a session, the shared account.
 */
export function accountBalance(): number {
  const { journal, practice } = useWorkspace.getState();
  const session = activeSession();
  return session ? session.capital + sessionProfit(journal, session) : practice.capital + practiceProfit(journal, practice.epoch);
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
    const session = get().sessionId ?? undefined;
    gone.forEach((t) => workspace.removeJournal(t.id));
    closed.forEach((t) => workspace.saveJournal({ ...toEntry(t), session }));
  };

  /** Stores where the session is: its time, open trade and pending orders. Closed trades are already in the journal. */
  const persist = () => {
    const { status, sessionId, now, speed, trades, orders, missed } = get();
    if (status !== 'on' || !sessionId) return;
    const { chart, replaySessions, saveReplaySession } = useWorkspace.getState();
    const old = replaySessions.find((s) => s.id === sessionId);
    if (!old) return;
    saveReplaySession({
      ...old, symbol: chart.symbol, timeframe: chart.timeframe, now, speed, missed, orders,
      position: trades.find(isOpen) ?? null, updatedAt: Date.now(),
    });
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

    sessionId: null,
    title: '',
    missed: 0,

    pick: () => {
      persist();
      set({ status: 'picking', playing: false, sessionId: null, missed: 0, orders: [], ...derive([]) });
    },
    setTitle: (title) => set({ title }),
    start: (now) => {
      const { chart, practice, saveReplaySession } = useWorkspace.getState();
      const at = Date.now();
      const session: ReplaySession = {
        id: uid(), title: cleanTitle(get().title, defaultTitle(chart.symbol, now)), symbol: chart.symbol, timeframe: chart.timeframe,
        startedAt: now, now, speed: get().speed, capital: practice.capital, since: 0, missed: 0, position: null, orders: [],
        createdAt: at, updatedAt: at,
      };
      saveReplaySession(session);
      set({ status: 'on', now, playing: false, sessionId: session.id, title: '', missed: 0, orders: [], ...derive([]) });
    },
    save: persist,
    resume: (id) => {
      const { replaySessions, journal, setSymbol, setTimeframe } = useWorkspace.getState();
      const session = replaySessions.find((s) => s.id === id);
      if (!session) return false;
      persist();
      // The chart goes back to the market the session was left on before replay starts there.
      setSymbol(session.symbol);
      setTimeframe(session.timeframe);
      const closed = journal.filter((e) => e.session === id && e.exit !== null).map(fromEntry);
      const trades = [...(session.position ? [session.position] : []), ...closed].sort((a, b) => b.openedSeen - a.openedSeen);
      set({
        status: 'on', now: session.now, speed: session.speed, playing: false, sessionId: id, title: '', missed: session.missed,
        orders: session.orders, ...derive(trades),
      });
      return true;
    },
    // The session is kept as it was left, including an open trade, and continues from there.
    exit: () => {
      persist();
      set({ status: 'off', playing: false, sessionId: null, missed: 0, orders: [], ...derive([]) });
    },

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
          openedAt: now, closedAt: null, entry: bar.close, exit: null, peak: bar.close, trough: bar.close,
          setup: 'Replay practice', notes: '', source: 'replay', epoch: practice.epoch,
          openedSeen: now, closedSeen: null, armedFrom: now,
        };
        set({ ...derive([trade, ...trades]) });
        persist();
        return null;
      }
      if (orders.length >= MAX_ORDERS) return `At most ${MAX_ORDERS} pending orders.`;
      const pending: PracticeOrder = {
        id: uid(), symbol, side: order.side, size: order.size, kind, price: entry,
        stop: order.stop, target: order.target, placedAt: now, drawing: order.drawing,
      };
      set({ orders: [...orders, pending] });
      persist();
      return null;
    },
    close: (price) => {
      const { trades, now } = get();
      const open = trades.find(isOpen);
      if (!open) return;
      const done: PracticeTrade = { ...withRange(open, price, price), exit: price, closedAt: now, closedSeen: now };
      set(derive(trades.map((t) => (t.id === done.id ? done : t))));
      journal([done], []);
      persist();
    },
    cancelOrder: (id) => {
      const gone = get().orders.some((o) => o.id === id);
      set((s) => ({ orders: s.orders.filter((o) => o.id !== id), missed: s.missed + (gone ? 1 : 0) }));
      persist();
    },
    settle: (symbol, bars, tfSeconds) => {
      const { epoch } = useWorkspace.getState().practice;
      const result = settleLedger(get(), symbol, bars, tfSeconds, epoch);
      if (!result.opened.length && !result.closed.length && !result.ranged) return;
      set({ orders: result.orders, ...derive(result.trades) });
      journal(result.closed, []);
      // A fill or an exit is saved at once; a widening range is picked up by the periodic save.
      if (result.opened.length || result.closed.length) persist();
    },
    rewind: (to) => {
      const back = rewindLedger(get(), to);
      // One update, so the chart seeks to the same moment the account is put back to.
      set({ now: to, orders: back.orders, ...derive(back.trades) });
      journal([], [...back.dropped, ...back.reopened]);
      persist();
    },
    resetAccount: (capital) => {
      const { resetPractice, saveReplaySession } = useWorkspace.getState();
      resetPractice(capital);
      const session = activeSession();
      // A session's account restarts from its own point: earlier trades stay in the journal but stop counting.
      if (session) saveReplaySession({ ...session, capital: Math.max(1, capital), since: Date.now(), updatedAt: Date.now() });
      set({ orders: [], ...derive([]) });
      persist();
    },
  };
});
