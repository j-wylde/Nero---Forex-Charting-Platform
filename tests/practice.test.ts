import { beforeEach, describe, expect, it } from 'vitest';
import { createDrawing, type Drawing } from '@/lib/drawings/model';
import { isJournalEntry } from '@/lib/journal';
import type { Candle } from '@/lib/market/types';
import {
  entryBarExit, orderFill, orderFromTool, orderKind, practiceProfit, rewindLedger, settleLedger,
  type Ledger, type PracticeOrder,
} from '@/lib/trading/practice';
import { accountBalance, useReplay } from '@/store/replay';
import { sanitizePractice, useWorkspace } from '@/store/workspace';

const MIN = 60;
const T0 = 1_700_000_000 - (1_700_000_000 % 3600); // a round hour: "9:00"
const bar = (time: number, open: number, high: number, low: number, close: number): Candle => ({ time, open, high, low, close, volume: 1 });
const flat = (time: number, price: number) => bar(time, price, price, price, price);

describe('pending orders', () => {
  it('tells limit, stop and market apart from the last close', () => {
    expect(orderKind('long', 99, 100)).toBe('limit');
    expect(orderKind('long', 101, 100)).toBe('stop');
    expect(orderKind('short', 101, 100)).toBe('limit');
    expect(orderKind('short', 99, 100)).toBe('stop');
    expect(orderKind('long', 100, 100)).toBe('market');
  });

  it('fills at the level, or at the open when the bar gaps through it', () => {
    expect(orderFill({ side: 'long', kind: 'limit', price: 99 }, bar(0, 100, 101, 98, 100))).toBe(99);
    expect(orderFill({ side: 'long', kind: 'limit', price: 99 }, bar(0, 97, 98, 96, 97))).toBe(97);
    expect(orderFill({ side: 'long', kind: 'limit', price: 99 }, bar(0, 100, 101, 99.5, 100))).toBeNull();
    expect(orderFill({ side: 'long', kind: 'stop', price: 101 }, bar(0, 100, 102, 99, 101))).toBe(101);
    expect(orderFill({ side: 'long', kind: 'stop', price: 101 }, bar(0, 103, 104, 102, 103))).toBe(103);
    expect(orderFill({ side: 'short', kind: 'limit', price: 101 }, bar(0, 100, 102, 99, 100))).toBe(101);
    expect(orderFill({ side: 'short', kind: 'stop', price: 99 }, bar(0, 100, 101, 98, 99))).toBe(99);
    expect(orderFill({ side: 'short', kind: 'stop', price: 99 }, bar(0, 100, 101, 100, 100))).toBeNull();
  });

  it('counts the stop first when one bar reaches both levels', () => {
    const long = { side: 'long' as const, stop: 98, target: 104 };
    expect(entryBarExit(long, 99, bar(0, 100, 105, 97, 100))).toEqual({ price: 98, reason: 'stop' });
    expect(entryBarExit(long, 99, bar(0, 100, 105, 99, 104))).toEqual({ price: 104, reason: 'target' });
    // The target may have been reached before the limit filled, so it does not count.
    expect(entryBarExit(long, 99, bar(0, 105, 106, 99, 101))).toBeNull();
    // A gap through the stop never fills better than the entry.
    expect(entryBarExit(long, 96, bar(0, 96, 97, 95, 96))).toEqual({ price: 96, reason: 'stop' });
  });

  const order = (patch: Partial<PracticeOrder> = {}): PracticeOrder => ({
    id: 'o1', symbol: 'BINANCE:BTCUSD', side: 'long', size: 10, kind: 'limit', price: 99, stop: 95, target: 110, placedAt: T0, ...patch,
  });

  it('fills only on bars after it was placed, then stops or targets the trade out', () => {
    let ledger: Ledger = { trades: [], orders: [order()] };
    // A bar from before the order was placed cannot fill it.
    let result = settleLedger(ledger, 'BINANCE:BTCUSD', [bar(T0 - MIN, 100, 100, 90, 95)], MIN, 0);
    expect(result.opened).toHaveLength(0);
    result = settleLedger(ledger, 'BINANCE:BTCUSD', [bar(T0, 100, 101, 99, 100)], MIN, 0);
    expect(result.opened).toHaveLength(1);
    expect(result.trades[0]).toMatchObject({ entry: 99, openedAt: T0, openedSeen: T0 + MIN, exit: null, source: 'replay' });
    expect(result.orders).toHaveLength(0);
    ledger = result;
    result = settleLedger(ledger, 'BINANCE:BTCUSD', [flat(T0 + MIN, 100), bar(T0 + 2 * MIN, 100, 111, 100, 110)], MIN, 0);
    expect(result.closed).toHaveLength(1);
    expect(result.trades[0]).toMatchObject({ exit: 110, closedAt: T0 + 2 * MIN, closedSeen: T0 + 3 * MIN });
  });

  it('keeps one trade at a time: a second order waits and cannot fill on the closing bar', () => {
    const first = order({ id: 'a' });
    const second = order({ id: 'b', price: 99 });
    let result = settleLedger({ trades: [], orders: [first, second] }, 'BINANCE:BTCUSD', [bar(T0, 100, 101, 99, 100)], MIN, 0);
    expect(result.opened).toHaveLength(1);
    expect(result.orders.map((o) => o.id)).toEqual(['b']);
    // The stop closes the first trade; the second order may not fill on that same bar.
    result = settleLedger(result, 'BINANCE:BTCUSD', [bar(T0 + MIN, 99, 100, 94, 95)], MIN, 0);
    expect(result.closed).toHaveLength(1);
    expect(result.orders.map((o) => o.id)).toEqual(['b']);
    result = settleLedger(result, 'BINANCE:BTCUSD', [bar(T0 + 2 * MIN, 96, 100, 95, 99)], MIN, 0);
    expect(result.opened).toHaveLength(1);
    expect(result.orders).toHaveLength(0);
  });

  it('rewinding past a fill puts the order back; before it was placed, removes it', () => {
    const filled = settleLedger({ trades: [], orders: [order({ placedAt: T0 })] }, 'BINANCE:BTCUSD', [bar(T0 + 5 * MIN, 100, 101, 99, 100)], MIN, 0);
    const before = rewindLedger(filled, T0 + 5 * MIN);
    expect(before.trades).toHaveLength(0);
    expect(before.dropped).toHaveLength(1);
    expect(before.orders.map((o) => o.id)).toEqual(['o1']);
    expect(rewindLedger(filled, T0 + 6 * MIN).trades).toHaveLength(1);
    expect(rewindLedger(filled, T0 - MIN).orders).toHaveLength(0);
  });
});

describe('position tool', () => {
  it('turns a long or short tool into an order from its own levels', () => {
    const long = createDrawing('long', [{ time: T0, price: 100 }, { time: T0 + 10 * MIN, price: 98 }]);
    expect(orderFromTool(long, 103)).toMatchObject({ side: 'long', price: 100, stop: 98, target: 104, kind: 'limit' });
    expect(orderFromTool(long, 99)).toMatchObject({ kind: 'stop' });
    const short = createDrawing('short', [{ time: T0, price: 100 }, { time: T0 + 10 * MIN, price: 102 }]) as Drawing;
    expect(orderFromTool(short, 97)).toMatchObject({ side: 'short', price: 100, stop: 102, target: 96, kind: 'limit' });
    expect(orderFromTool(short, 103).kind).toBe('stop');
    expect(orderFromTool(short, 100).kind).toBe('market');
  });
});

describe('practice account', () => {
  beforeEach(() => {
    useWorkspace.setState({ journal: [], practice: { capital: 10_000, epoch: 0 } });
    useReplay.setState({ status: 'on', now: T0, playing: false, trades: [], orders: [], position: null, closed: [] });
  });

  const last = flat(T0 - MIN, 100);

  it('adds closed profit to the balance and takes it away when the replay goes back before the exit', () => {
    // 9:00 buy 100 units at 100.
    expect(useReplay.getState().open({ side: 'long', size: 100, stop: null, target: null }, 'BINANCE:BTCUSD', last)).toBeNull();
    // 9:30 close at 102: +200.
    useReplay.setState({ now: T0 + 30 * MIN });
    useReplay.getState().close(102);
    expect(accountBalance()).toBe(10_200);
    expect(useWorkspace.getState().journal).toHaveLength(1);
    // 10:00 carries on.
    useReplay.setState({ now: T0 + 60 * MIN });
    expect(accountBalance()).toBe(10_200);

    // Rewind to 9:15: the profit is reversed and the trade is open again at its 9:15 state.
    useReplay.getState().rewind(T0 + 15 * MIN);
    expect(useReplay.getState().now).toBe(T0 + 15 * MIN);
    expect(accountBalance()).toBe(10_000);
    expect(useWorkspace.getState().journal).toHaveLength(0);
    expect(useReplay.getState().position).toMatchObject({ entry: 100, size: 100, exit: null, closedAt: null });
    expect(useReplay.getState().closed).toHaveLength(0);

    // Closing again at 9:45 books it again.
    useReplay.setState({ now: T0 + 45 * MIN });
    useReplay.getState().close(101);
    expect(accountBalance()).toBe(10_100);

    // Rewinding to before the trade existed removes it altogether.
    useReplay.getState().rewind(T0 - 10 * MIN);
    expect(useReplay.getState().position).toBeNull();
    expect(useReplay.getState().trades).toHaveLength(0);
    expect(accountBalance()).toBe(10_000);
  });

  it('keeps a loss that was made before the rewind point', () => {
    useReplay.getState().open({ side: 'short', size: 10, stop: null, target: null }, 'BINANCE:BTCUSD', last);
    useReplay.setState({ now: T0 + 10 * MIN });
    useReplay.getState().close(105); // −50
    expect(accountBalance()).toBe(9_950);
    useReplay.setState({ now: T0 + 20 * MIN });
    useReplay.getState().rewind(T0 + 15 * MIN);
    expect(accountBalance()).toBe(9_950);
  });

  it('a limit order from a position tool fills and exits by itself, and the whole run is undone by going back', () => {
    const tool = createDrawing('long', [{ time: T0, price: 99 }, { time: T0 + 10 * MIN, price: 97 }]);
    const levels = orderFromTool(tool, 100);
    expect(levels.kind).toBe('limit');
    const { kind: _kind, ...input } = levels;
    expect(useReplay.getState().open({ ...input, size: 10 }, 'BINANCE:BTCUSD', last)).toBeNull();
    expect(useReplay.getState().orders).toHaveLength(1);
    expect(useReplay.getState().position).toBeNull();

    // Bar 1 dips to 99: filled. Bar 2 reaches the target 103.
    useReplay.setState({ now: T0 + MIN });
    useReplay.getState().settle('BINANCE:BTCUSD', [bar(T0, 100, 101, 99, 100)], MIN);
    expect(useReplay.getState().position).toMatchObject({ entry: 99, stop: 97, target: 103 });
    useReplay.setState({ now: T0 + 2 * MIN });
    useReplay.getState().settle('BINANCE:BTCUSD', [bar(T0 + MIN, 100, 104, 100, 103)], MIN);
    expect(useReplay.getState().position).toBeNull();
    expect(accountBalance()).toBe(10_040); // (103 − 99) × 10
    expect(useWorkspace.getState().journal[0]).toMatchObject({ entry: 99, exit: 103, source: 'replay' });

    // Back to before the target bar: the trade is open again and the profit is gone.
    useReplay.getState().rewind(T0 + MIN);
    expect(accountBalance()).toBe(10_000);
    expect(useReplay.getState().position).toMatchObject({ entry: 99, exit: null });
    // Back to before the fill: no trade, the order waits again.
    useReplay.getState().rewind(T0);
    expect(useReplay.getState().position).toBeNull();
    expect(useReplay.getState().orders).toHaveLength(1);
  });

  it('refuses a stop or target on the wrong side, and a second trade', () => {
    const { open } = useReplay.getState();
    expect(open({ side: 'long', size: 1, stop: 101, target: null }, 'BINANCE:BTCUSD', last)).toMatch(/correct sides/);
    expect(open({ side: 'long', size: 0, stop: null, target: null }, 'BINANCE:BTCUSD', last)).toMatch(/size/);
    expect(open({ side: 'long', size: 1, stop: null, target: null }, 'BINANCE:BTCUSD', last)).toBeNull();
    expect(useReplay.getState().open({ side: 'short', size: 1, stop: null, target: null }, 'BINANCE:BTCUSD', last)).toMatch(/open trade/);
  });

  it('a reset starts a new account with the chosen capital and ignores earlier trades', () => {
    useReplay.getState().open({ side: 'long', size: 100, stop: null, target: null }, 'BINANCE:BTCUSD', last);
    useReplay.setState({ now: T0 + MIN });
    useReplay.getState().close(102);
    expect(accountBalance()).toBe(10_200);
    useReplay.getState().resetAccount(5_000);
    expect(accountBalance()).toBe(5_000);
    expect(useWorkspace.getState().practice).toEqual({ capital: 5_000, epoch: 1 });
    // The old trade stays in the journal as history.
    expect(useWorkspace.getState().journal).toHaveLength(1);
    expect(practiceProfit(useWorkspace.getState().journal, 1)).toBe(0);
  });

  it('refuses new trades when the account has no equity left', () => {
    useWorkspace.setState({ practice: { capital: 100, epoch: 0 } });
    useReplay.getState().open({ side: 'long', size: 100, stop: null, target: null }, 'BINANCE:BTCUSD', last);
    useReplay.setState({ now: T0 + MIN });
    useReplay.getState().close(98); // −200
    expect(accountBalance()).toBe(-100);
    expect(useReplay.getState().open({ side: 'long', size: 1, stop: null, target: null }, 'BINANCE:BTCUSD', last)).toMatch(/no equity/);
  });
});

describe('saved practice settings', () => {
  it('repairs bad values and keeps the epoch on journal entries', () => {
    expect(sanitizePractice(undefined)).toEqual({ capital: 10_000, epoch: 0 });
    expect(sanitizePractice({ capital: -5, epoch: 2.5 })).toEqual({ capital: 10_000, epoch: 0 });
    expect(sanitizePractice({ capital: 2500.456, epoch: 3 })).toEqual({ capital: 2500.46, epoch: 3 });
    const entry = {
      id: 'x', symbol: 'BINANCE:BTCUSD', side: 'long', openedAt: 1, closedAt: null, entry: 1, stop: null, target: null,
      exit: null, size: 1, setup: '', notes: '', source: 'replay', epoch: 2,
    };
    expect(isJournalEntry(entry)).toBe(true);
    expect(isJournalEntry({ ...entry, epoch: 'a' })).toBe(false);
  });
});
