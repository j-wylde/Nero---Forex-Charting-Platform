import { checkExit, type Bracket } from '@/lib/trading/paper';
import type { Candle } from '@/lib/market/types';

/**
 * Simulated order execution for strategies.
 *
 * Fill rules, chosen so a backtest can never use information it did not have:
 * - Orders are placed when a bar closes and can fill from the next bar on.
 * - Market orders fill at the next open.
 * - Stop and limit entries fill when a later bar reaches the price, or at the
 *   open if that bar gaps past it.
 * - If one bar reaches both the stop and the target, the stop is assumed first.
 * - A position opened part-way through a bar can be stopped out on that bar, but
 *   cannot take profit on it.
 * - Trailing stops move at the close and apply from the following bar.
 * Every fill pays half the spread. Market and stop fills also pay slippage.
 */

export type Sizing = 'fixed' | 'lots' | 'percent' | 'risk';
export type CommissionType = 'percent' | 'unit' | 'order';
/** How profit in the quote currency turns into account currency. */
export type Conversion = 'quote' | 'base' | 'none';

export interface BrokerSettings {
  initialCapital: number;
  sizing: Sizing;
  sizeValue: number;
  /** Units in one lot, used by lot sizing. */
  lotSize: number;
  commissionType: CommissionType;
  commission: number;
  /** In price units. */
  spread: number;
  slippage: number;
  leverage: number;
  /** UTC seconds; null means unbounded. */
  from: number | null;
  to: number | null;
  /** Most entries open at once in one direction. */
  pyramiding: number;
  conversion: Conversion;
  mintick: number;
}

export const DEFAULT_BROKER: BrokerSettings = {
  initialCapital: 10_000, sizing: 'percent', sizeValue: 100, lotSize: 100_000, commissionType: 'percent', commission: 0,
  spread: 0, slippage: 0, leverage: 100, from: null, to: null, pyramiding: 1, conversion: 'quote', mintick: 0.00001,
};

export type ExitReason = 'stop' | 'target' | 'trail' | 'close' | 'reverse' | 'end';

export interface Trade {
  id: number;
  entryId: string;
  side: 'long' | 'short';
  qty: number;
  entryTime: number;
  entryPrice: number;
  exitTime: number;
  exitPrice: number;
  /** Account currency, after commission. */
  pnl: number;
  pnlPercent: number;
  commission: number;
  reason: ExitReason;
  bars: number;
  /** Best and worst open profit while the trade was running. */
  runUp: number;
  drawdown: number;
}

export interface EquityPoint {
  time: number;
  equity: number;
}

export interface EntryOrder {
  id: string;
  direction: 1 | -1;
  qty?: number;
  limit?: number;
  stop?: number;
}

export interface ExitOrder {
  id: string;
  /** Empty applies to every entry. */
  fromEntry: string;
  /** Distances in ticks from the entry price. */
  profit?: number;
  loss?: number;
  /** Absolute prices. */
  limit?: number;
  stop?: number;
  trailPrice?: number;
  trailPoints?: number;
  trailOffset?: number;
}

interface Lot {
  entryId: string;
  direction: 1 | -1;
  qty: number;
  entryPrice: number;
  entryBar: number;
  entryTime: number;
  commission: number;
  trailStop: number | null;
  /** Best price seen since the trail was armed. */
  trailBest: number | null;
  runUp: number;
  drawdown: number;
}

const MAX_TRADES = 20_000;

export class Broker {
  settings: BrokerSettings;
  readonly trades: Trade[] = [];
  readonly equity: EquityPoint[] = [];
  readonly warnings = new Set<string>();

  private lots: Lot[] = [];
  private entries = new Map<string, EntryOrder>();
  private exits = new Map<string, ExitOrder>();
  private closing = new Set<Lot>();
  private realized = 0;
  private bar = 0;
  private candle: Candle | null = null;
  private lastInRange = false;

  constructor(settings: Partial<BrokerSettings> = {}) {
    this.settings = { ...DEFAULT_BROKER, ...settings };
  }

  // ------------------------------------------------------------ readings

  get positionSize() {
    return this.lots.reduce((total, l) => total + l.direction * l.qty, 0);
  }

  get averagePrice() {
    const size = this.lots.reduce((total, l) => total + l.qty, 0);
    return size ? this.lots.reduce((total, l) => total + l.entryPrice * l.qty, 0) / size : NaN;
  }

  get netProfit() {
    return this.realized;
  }

  get openCount() {
    return this.lots.length;
  }

  get equityNow() {
    const price = this.candle?.close;
    const open = price === undefined ? 0 : this.lots.reduce((total, l) => total + this.gross(l, price) - l.commission, 0);
    return this.settings.initialCapital + this.realized + open;
  }

  // ------------------------------------------------------------ orders

  private inRange(candle: Candle) {
    const { from, to } = this.settings;
    return (from === null || candle.time >= from) && (to === null || candle.time <= to);
  }

  private get accepting() {
    return this.candle !== null && this.inRange(this.candle) && !this.lastInRange;
  }

  entry(order: EntryOrder) {
    if (!this.accepting) return;
    if (order.qty !== undefined && !(order.qty > 0)) return;
    if (!this.entries.has(order.id) && this.entries.size >= 100) return;
    this.entries.set(order.id, order);
  }

  exit(order: ExitOrder) {
    if (!this.accepting) return;
    const matches = (id: string) => order.fromEntry === '' || order.fromEntry === id;
    // An exit with nothing to close, now or pending, is ignored.
    if (!this.lots.some((l) => matches(l.entryId)) && ![...this.entries.keys()].some(matches)) return;
    this.exits.set(`${order.id}\u0000${order.fromEntry}`, order);
  }

  close(entryId: string) {
    if (this.accepting) for (const lot of this.lots) if (lot.entryId === entryId) this.closing.add(lot);
  }

  closeAll() {
    if (this.accepting) for (const lot of this.lots) this.closing.add(lot);
  }

  cancel(id: string | null) {
    if (id === null) {
      this.entries.clear();
      this.exits.clear();
      return;
    }
    this.entries.delete(id);
    for (const [key, order] of this.exits) if (order.id === id) this.exits.delete(key);
  }

  // ------------------------------------------------------------ execution

  private factor(price: number) {
    return this.settings.conversion === 'base' ? 1 / price : 1;
  }

  private gross(lot: Lot, price: number) {
    return (price - lot.entryPrice) * lot.direction * lot.qty * this.factor(price);
  }

  private fillPrice(price: number, buying: boolean, slips: boolean) {
    const cost = this.settings.spread / 2 + (slips ? this.settings.slippage : 0);
    return price + (buying ? cost : -cost);
  }

  private fee(qty: number, price: number) {
    const { commissionType, commission } = this.settings;
    if (commissionType === 'percent') return (qty * price * this.factor(price) * commission) / 100;
    return commissionType === 'unit' ? qty * commission : commission;
  }

  /** The stop and target an exit order puts on a position. */
  private levels(lot: Pick<Lot, 'entryId' | 'direction' | 'entryPrice'>) {
    const { mintick } = this.settings;
    let stop: number | null = null;
    let target: number | null = null;
    let trail: ExitOrder | null = null;
    for (const order of this.exits.values()) {
      if (order.fromEntry !== '' && order.fromEntry !== lot.entryId) continue;
      const s = order.stop ?? (order.loss === undefined ? undefined : lot.entryPrice - lot.direction * order.loss * mintick);
      const t = order.limit ?? (order.profit === undefined ? undefined : lot.entryPrice + lot.direction * order.profit * mintick);
      // With several exits, the level nearest the price wins.
      if (s !== undefined) stop = stop === null ? s : lot.direction === 1 ? Math.max(stop, s) : Math.min(stop, s);
      if (t !== undefined) target = target === null ? t : lot.direction === 1 ? Math.min(target, t) : Math.max(target, t);
      if (order.trailOffset !== undefined && (order.trailPoints !== undefined || order.trailPrice !== undefined)) trail = order;
    }
    return { stop, target, trail };
  }

  private bracket(lot: Lot): { bracket: Bracket; trailing: boolean } {
    const { stop, target } = this.levels(lot);
    const trail = lot.trailStop;
    const trailing = trail !== null && (stop === null || (trail - stop) * lot.direction > 0);
    return {
      bracket: { side: lot.direction === 1 ? 'long' : 'short', stop: trailing ? trail : stop, target },
      trailing,
    };
  }

  private quantity(order: EntryOrder, price: number): number {
    const { sizing, sizeValue, lotSize, leverage } = this.settings;
    const equity = this.settings.initialCapital + this.realized;
    if (equity <= 0) {
      this.warnings.add('The account ran out of money, so later orders were skipped.');
      return 0;
    }
    const factor = this.factor(price);
    let qty: number;
    if (order.qty !== undefined) qty = order.qty;
    else if (sizing === 'fixed') qty = sizeValue;
    else if (sizing === 'lots') qty = sizeValue * lotSize;
    else if (sizing === 'percent') qty = (equity * sizeValue) / 100 / (price * factor);
    else {
      const { stop } = this.levels({ entryId: order.id, direction: order.direction, entryPrice: price });
      const distance = stop === null ? 0 : (price - stop) * order.direction;
      if (!(distance > 0)) {
        this.warnings.add('Risk sizing needs strategy.exit() with a stop on the losing side. Orders without one were skipped.');
        return 0;
      }
      qty = (equity * sizeValue) / 100 / (distance * factor);
    }
    const others = this.lots.reduce((total, l) => total + l.qty * price * factor, 0);
    const most = Math.max(0, equity * leverage - others) / (price * factor);
    if (qty > most * (1 + 1e-9)) {
      this.warnings.add(`Some orders were reduced to stay within ${leverage}:1 leverage.`);
      qty = most;
    }
    return qty > 0 && Number.isFinite(qty) ? qty : 0;
  }

  private open(order: EntryOrder, raw: number, slips: boolean): Lot | null {
    // An opposite entry reverses the position.
    for (const lot of this.lots.filter((l) => l.direction !== order.direction)) this.settle(lot, raw, slips, 'reverse');
    if (this.lots.length >= Math.max(1, this.settings.pyramiding)) return null;
    const price = this.fillPrice(raw, order.direction === 1, slips);
    const qty = this.quantity(order, price);
    if (!qty) return null;
    const lot: Lot = {
      entryId: order.id, direction: order.direction, qty, entryPrice: price, entryBar: this.bar, entryTime: this.candle!.time,
      commission: this.fee(qty, price), trailStop: null, trailBest: null, runUp: 0, drawdown: 0,
    };
    this.lots.push(lot);
    return lot;
  }

  private settle(lot: Lot, raw: number, slips: boolean, reason: ExitReason) {
    const price = this.fillPrice(raw, lot.direction === -1, slips);
    const commission = lot.commission + this.fee(lot.qty, price);
    const pnl = this.gross(lot, price) - commission;
    this.realized += pnl;
    this.lots = this.lots.filter((l) => l !== lot);
    this.closing.delete(lot);
    // Exits tied to this entry are finished with it.
    if (!this.lots.some((l) => l.entryId === lot.entryId)) {
      for (const [key, order] of this.exits) {
        if (order.fromEntry === lot.entryId || (order.fromEntry === '' && !this.lots.length)) this.exits.delete(key);
      }
    }
    if (this.trades.length >= MAX_TRADES) {
      this.warnings.add(`Only the first ${MAX_TRADES} trades are listed.`);
      return;
    }
    const cost = lot.entryPrice * lot.qty * this.factor(lot.entryPrice);
    this.trades.push({
      id: this.trades.length + 1, entryId: lot.entryId, side: lot.direction === 1 ? 'long' : 'short', qty: lot.qty,
      entryTime: lot.entryTime, entryPrice: lot.entryPrice, exitTime: this.candle!.time, exitPrice: price,
      pnl, pnlPercent: cost ? (pnl / cost) * 100 : 0, commission, reason, bars: this.bar - lot.entryBar,
      runUp: Math.max(lot.runUp, pnl), drawdown: Math.min(lot.drawdown, pnl),
    });
  }

  private protect(lot: Lot, bar: Candle, openedMidBar: boolean) {
    const { bracket, trailing } = this.bracket(lot);
    if (openedMidBar) {
      const { stop } = bracket;
      if (stop !== null && (lot.direction === 1 ? bar.low <= stop : bar.high >= stop)) {
        this.settle(lot, stop, true, trailing ? 'trail' : 'stop');
      }
      return;
    }
    const hit = checkExit(bracket, bar);
    if (hit) this.settle(lot, hit.price, hit.reason === 'stop', hit.reason === 'target' ? 'target' : trailing ? 'trail' : 'stop');
  }

  /** Fills what was waiting when this bar opened, then whatever its range reaches. */
  beginBar(i: number, candles: Candle[]) {
    const bar = candles[i];
    this.bar = i;
    this.candle = bar;
    const next = candles[i + 1];
    this.lastInRange = this.inRange(bar) && (!next || !this.inRange(next));
    if (!this.inRange(bar)) return;

    for (const lot of [...this.closing]) this.settle(lot, bar.open, true, 'close');

    const resting: EntryOrder[] = [];
    for (const order of [...this.entries.values()]) {
      if (order.limit === undefined && order.stop === undefined) {
        this.entries.delete(order.id);
        this.open(order, bar.open, true);
      } else resting.push(order);
    }

    for (const lot of [...this.lots]) this.protect(lot, bar, false);

    for (const order of resting) {
      const buying = order.direction === 1;
      const stop = order.stop;
      const limit = order.limit;
      let price: number | null = null;
      let slips = false;
      if (stop !== undefined && (buying ? bar.high >= stop : bar.low <= stop)) {
        price = buying ? Math.max(bar.open, stop) : Math.min(bar.open, stop);
        slips = true;
      } else if (stop === undefined && limit !== undefined && (buying ? bar.low <= limit : bar.high >= limit)) {
        price = buying ? Math.min(bar.open, limit) : Math.max(bar.open, limit);
      }
      if (price === null) continue;
      this.entries.delete(order.id);
      const lot = this.open(order, price, slips);
      if (lot) this.protect(lot, bar, price !== bar.open);
    }
  }

  /** Updates open positions with the completed bar and records equity. */
  endBar(i: number, candles: Candle[]) {
    const bar = candles[i];
    if (!this.inRange(bar)) return;
    const { mintick } = this.settings;
    for (const lot of this.lots) {
      const best = lot.direction === 1 ? bar.high : bar.low;
      const worst = lot.direction === 1 ? bar.low : bar.high;
      // On the entry bar the range may predate the fill, so only the close counts.
      const entered = lot.entryBar === i;
      lot.runUp = Math.max(lot.runUp, this.gross(lot, entered ? bar.close : best));
      lot.drawdown = Math.min(lot.drawdown, this.gross(lot, entered ? bar.close : worst));
      const { trail } = this.levels(lot);
      if (!trail) continue;
      const activation = trail.trailPrice ?? lot.entryPrice + lot.direction * trail.trailPoints! * mintick;
      const reach = entered ? bar.close : best;
      if (lot.trailBest === null && (reach - activation) * lot.direction < 0) continue;
      lot.trailBest = lot.trailBest === null || (reach - lot.trailBest) * lot.direction > 0 ? reach : lot.trailBest;
      const candidate = lot.trailBest - lot.direction * trail.trailOffset! * mintick;
      if (lot.trailStop === null || (candidate - lot.trailStop) * lot.direction > 0) lot.trailStop = candidate;
    }
    if (this.lastInRange) {
      for (const lot of [...this.lots]) this.settle(lot, bar.close, true, 'end');
      this.entries.clear();
      this.exits.clear();
    }
    this.equity.push({ time: bar.time, equity: this.equityNow });
  }
}
