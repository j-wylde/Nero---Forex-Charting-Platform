import type { Drawing } from '@/lib/drawings/model';
import { tradeMove, type JournalEntry } from '@/lib/journal';
import type { Candle } from '@/lib/market/types';
import { uid } from '@/lib/uid';
import { checkExit, type ExitFill, type Side } from './paper';

/**
 * Practice trading during bar replay: pending orders, trades, and rewinding.
 *
 * Every event is stamped with the replay time at which it became visible (its
 * "seen" time). Rewinding to a time T keeps what was seen by T and undoes the
 * rest, so the account behaves as if the user travelled back in time.
 */

/** A limit waits for price to come back to a level; a stop waits for it to break through. */
export type OrderKind = 'limit' | 'stop';

export interface PracticeOrder {
  id: string;
  symbol: string;
  side: Side;
  size: number;
  kind: OrderKind;
  /** The level that triggers the entry. */
  price: number;
  stop: number | null;
  target: number | null;
  /** Replay time at which the order was placed; only later bars can fill it. */
  placedAt: number;
  /** The position-tool drawing the levels were read from, if any. */
  drawing?: string;
}

export interface PracticeTrade extends JournalEntry {
  /** Replay time at which the entry became visible. */
  openedSeen: number;
  /** Replay time at which the exit became visible; null while open. */
  closedSeen: number | null;
  /** First bar that can stop or target the trade out. */
  armedFrom: number;
  /** The pending order this trade was filled from; put back if the fill is rewound away. */
  order?: PracticeOrder;
}

export interface Ledger {
  /** Newest first, open and closed. */
  trades: PracticeTrade[];
  orders: PracticeOrder[];
}

export const MAX_ORDERS = 20;

/**
 * The journal's view of a trade. The replay times are kept as `seen` so a session can
 * rebuild its trades on resume; the pending order a trade came from is not needed.
 */
export function toEntry(trade: PracticeTrade): JournalEntry {
  const { openedSeen, closedSeen, armedFrom, order: _order, ...entry } = trade;
  return { ...entry, seen: [openedSeen, closedSeen, armedFrom] };
}

/** The reverse of `toEntry`, for resuming a session. Entries without replay times fall back to their own. */
export function fromEntry(entry: JournalEntry): PracticeTrade {
  const [openedSeen, closedSeen, armedFrom] = entry.seen ?? [entry.openedAt, entry.closedAt, entry.openedAt];
  const { seen: _seen, ...rest } = entry;
  return { ...rest, openedSeen, closedSeen, armedFrom };
}

/** Extremes are tracked only for trades followed from their entry; null or missing means unknown. */
export const tracksExtremes = (t: Pick<JournalEntry, 'peak' | 'trough'>) => typeof t.peak === 'number' && typeof t.trough === 'number';

/** Widens the price range a trade has been through. A trade whose range is unknown stays unknown. */
export function withRange<T extends JournalEntry>(trade: T, high: number, low: number): T {
  if (!tracksExtremes(trade)) return trade;
  const peak = Math.max(trade.peak as number, high);
  const trough = Math.min(trade.trough as number, low);
  return peak === trade.peak && trough === trade.trough ? trade : { ...trade, peak, trough };
}

export const isOpen = (trade: PracticeTrade) => trade.exit === null;

/**
 * What an entry at `price` is, given the market's last close: a limit when it
 * sits on the better side of the market, a stop when it sits on the worse side,
 * and a market order when it is the market price.
 */
export function orderKind(side: Side, price: number, last: number): OrderKind | 'market' {
  const better = (last - price) * (side === 'long' ? 1 : -1);
  return better > 0 ? 'limit' : better < 0 ? 'stop' : 'market';
}

/**
 * Where a pending order fills inside one bar, or null when the bar never reaches
 * its level. A bar that opens beyond the level fills at the open.
 */
export function orderFill(order: Pick<PracticeOrder, 'side' | 'kind' | 'price'>, bar: Candle): number | null {
  const buy = order.side === 'long';
  const needsFall = (order.kind === 'limit') === buy;
  if (needsFall) return bar.low <= order.price ? Math.min(bar.open, order.price) : null;
  return bar.high >= order.price ? Math.max(bar.open, order.price) : null;
}

/**
 * A trade can end on the very bar that filled it. Bar data cannot say what came
 * first, so a bar that touches the stop counts as the stop. The target counts
 * only when price must have been on the entry's far side before it: otherwise it
 * may have been reached before the entry happened.
 */
export function entryBarExit(
  trade: { side: Side; stop: number | null; target: number | null },
  entry: number,
  bar: Candle,
): ExitFill | null {
  const long = trade.side === 'long';
  const { stop, target } = trade;
  if (stop !== null && (long ? bar.low <= stop : bar.high >= stop)) {
    // A gap through the stop fills at the entry, never at a better price than the stop.
    return { price: long ? Math.min(stop, entry) : Math.max(stop, entry), reason: 'stop' };
  }
  if (target !== null) {
    const counts = long ? bar.open <= entry || bar.close >= target : bar.open >= entry || bar.close <= target;
    if (counts && (long ? bar.high >= target : bar.low <= target)) return { price: target, reason: 'target' };
  }
  return null;
}

export interface SettleResult extends Ledger {
  /** Trades opened by this call (pending orders that filled). */
  opened: PracticeTrade[];
  /** Trades closed by this call. */
  closed: PracticeTrade[];
  /** Whether the open trade's price range widened, so the session should be saved again. */
  ranged: boolean;
}

/**
 * Applies newly revealed bars of one market to the ledger: stops and targets of
 * the open trade, then pending orders. Only one trade is open at a time, and an
 * order cannot fill on the bar that ended the previous trade.
 */
export function settleLedger(
  ledger: Ledger, symbol: string, bars: Candle[], tfSeconds: number, epoch: number,
): SettleResult {
  let trades = ledger.trades;
  let orders = ledger.orders;
  const opened: PracticeTrade[] = [];
  const closed: PracticeTrade[] = [];
  let ranged = false;

  const close = (trade: PracticeTrade, fill: ExitFill, seen: number, at: number) => {
    const done: PracticeTrade = { ...trade, exit: fill.price, closedAt: at, closedSeen: seen };
    trades = trades.map((t) => (t.id === trade.id ? done : t));
    closed.push(done);
    return done;
  };

  for (const bar of bars) {
    const seen = bar.time + tfSeconds;
    const open = trades.find(isOpen);
    if (open) {
      if (open.symbol === symbol && bar.time >= open.armedFrom) {
        const widened = withRange(open, bar.high, bar.low);
        if (widened !== open) {
          trades = trades.map((t) => (t.id === open.id ? widened : t));
          ranged = true;
        }
        const fill = checkExit(widened, bar);
        if (fill) close(widened, fill, seen, bar.time);
      }
      continue;
    }
    for (const order of orders) {
      if (order.symbol !== symbol || bar.time < order.placedAt) continue;
      const price = orderFill(order, bar);
      if (price === null) continue;
      const trade: PracticeTrade = {
        id: uid(), symbol, side: order.side, size: order.size, stop: order.stop, target: order.target,
        openedAt: bar.time, closedAt: null, entry: price, exit: null, peak: price, trough: price,
        setup: `Replay practice · ${order.side === 'long' ? 'buy' : 'sell'} ${order.kind}`, notes: '', source: 'replay', epoch,
        openedSeen: seen, closedSeen: null, armedFrom: seen, order,
      };
      trades = [trade, ...trades];
      orders = orders.filter((o) => o.id !== order.id);
      opened.push(trade);
      const fill = entryBarExit(order, price, bar);
      if (fill) close(trade, fill, seen, bar.time);
      break;
    }
  }
  return { trades, orders, opened, closed, ranged };
}

export interface RewindResult extends Ledger {
  /** Trades that had not been opened yet at the new time; gone from the account. */
  dropped: PracticeTrade[];
  /** Trades that were still open at the new time; their exit is undone. */
  reopened: PracticeTrade[];
}

/**
 * Puts the ledger back as it was at replay time `to`. Trades opened later are
 * removed (a filled order becomes pending again), trades closed later are open
 * again, and orders placed later are cancelled.
 */
export function rewindLedger(ledger: Ledger, to: number): RewindResult {
  const dropped: PracticeTrade[] = [];
  const reopened: PracticeTrade[] = [];
  const restored: PracticeOrder[] = [];
  const trades: PracticeTrade[] = [];
  for (const trade of ledger.trades) {
    if (trade.openedSeen > to) {
      dropped.push(trade);
      if (trade.order && trade.order.placedAt <= to) restored.push(trade.order);
    } else if (trade.closedSeen !== null && trade.closedSeen > to) {
      // Its price range now includes bars that are no longer visible, so it is unknown.
      const open: PracticeTrade = { ...trade, exit: null, closedAt: null, closedSeen: null, peak: null, trough: null };
      reopened.push(open);
      trades.push(open);
    } else {
      trades.push(trade.closedSeen === null && tracksExtremes(trade) ? { ...trade, peak: null, trough: null } : trade);
    }
  }
  const orders = [...restored, ...ledger.orders.filter((o) => o.placedAt <= to)]
    .filter((o, i, all) => all.findIndex((x) => x.id === o.id) === i)
    .sort((a, b) => a.placedAt - b.placedAt);
  return { trades, orders, dropped, reopened };
}

/** Realised profit of the account's current epoch: closed replay trades in the journal. */
export function practiceProfit(journal: JournalEntry[], epoch: number): number {
  let sum = 0;
  for (const e of journal) {
    if (e.source === 'replay' && e.session === undefined && (e.epoch ?? 0) === epoch && e.exit !== null) sum += tradeMove(e, e.exit) * e.size;
  }
  return sum;
}

/** Profit of an open trade at `price`, before costs. */
export const openProfit = (trade: JournalEntry, price: number) => tradeMove(trade, price) * trade.size;

/** The entry, stop and target a Long or Short position tool describes, as an order. */
export function orderFromTool(drawing: Drawing, last: number) {
  const [entry, stop, target] = drawing.points;
  const side: Side = drawing.type === 'long' ? 'long' : 'short';
  return {
    side, price: entry.price, stop: stop.price, target: target.price,
    kind: orderKind(side, entry.price, last), drawing: drawing.id,
  };
}
