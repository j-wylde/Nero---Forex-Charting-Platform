import { requireTimeframe } from '@/lib/market/timeframes';
import type { Candle } from '@/lib/market/types';
import { ScriptWorker, type ScriptRunner } from './client';
import type { Trade } from './lang/broker';
import type { InputValue } from './model';
import type { ScriptRender, ShapeOutput } from './output';

export interface ChartScript {
  uid: string;
  source: string;
  inputs: Record<string, InputValue>;
}

export interface ScriptContext {
  symbol: string;
  timeframe: string;
  precision: number;
  forexDay: boolean;
}

/** Arrows where a strategy entered and crosses where it left. */
export function tradeMarkers(trades: Trade[], times: number[]): ShapeOutput[] {
  const at = new Map(times.map((time, index) => [time, index]));
  return trades.slice(-500).flatMap((trade) => {
    const long = trade.side === 'long';
    const shapes: ShapeOutput[] = [];
    const entry = at.get(trade.entryTime);
    const exit = at.get(trade.exitTime);
    if (entry !== undefined) {
      shapes.push({
        index: entry, location: long ? 'belowbar' : 'abovebar', price: trade.entryPrice,
        style: long ? 'arrowup' : 'arrowdown', color: long ? '#2962ff' : '#e040fb', text: long ? 'Buy' : 'Sell',
      });
    }
    // A position still open at the last bar has no real exit yet.
    if (exit !== undefined && trade.reason !== 'end') {
      shapes.push({ index: exit, location: 'absolute', price: trade.exitPrice, style: 'cross', color: trade.pnl >= 0 ? '#089981' : '#f23645', text: '' });
    }
    return shapes;
  });
}

type Listener = (renders: ScriptRender[], errors: Record<string, string>) => void;

/** Scripts recalculate over at most this many recent bars on a live chart. */
export const CHART_SCRIPT_BARS = 10_000;
const INTERVAL = 1000;

/** Keeps the scripts on one chart up to date as its bars change. */
export class ChartScripts {
  private items: ChartScript[] = [];
  private context: ScriptContext | null = null;
  private candles: Candle[] = [];
  private key = '';
  private generation = 0;
  private dirty = false;
  private running = false;
  private lastRun = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private worker: ScriptWorker | null = null;
  private disposed = false;
  private shown = false;

  constructor(private listener: Listener, private runner?: ScriptRunner) {}

  configure(items: ChartScript[], context: ScriptContext) {
    const key = JSON.stringify([items, context]);
    if (key === this.key) return;
    this.key = key;
    this.items = items;
    this.context = context;
    this.generation += 1;
    this.lastRun = 0;
    this.schedule();
  }

  update(candles: Candle[]) {
    // An empty list means the chart moved to other data.
    if (!candles.length) {
      this.generation += 1;
      this.lastRun = 0;
      this.publish([], {});
    }
    this.candles = candles;
    this.schedule();
  }

  private publish(renders: ScriptRender[], errors: Record<string, string>) {
    if (!renders.length && !Object.keys(errors).length && !this.shown) return;
    this.shown = renders.length > 0 || Object.keys(errors).length > 0;
    this.listener(renders, errors);
  }

  private schedule() {
    this.dirty = true;
    if (this.disposed || this.running || this.timer !== null) return;
    this.timer = setTimeout(() => void this.run(), Math.max(0, this.lastRun + INTERVAL - Date.now()));
  }

  private async run() {
    this.timer = null;
    if (this.disposed) return;
    this.dirty = false;
    const { items, context, generation } = this;
    const candles = this.candles.slice(-CHART_SCRIPT_BARS);
    if (!context || !items.length || !candles.length) {
      this.publish([], {});
      return;
    }
    this.running = true;
    this.lastRun = Date.now();
    const runner = this.runner ?? (this.worker ??= new ScriptWorker()).run;
    const times = candles.map((c) => c.time);
    const renders: ScriptRender[] = [];
    const errors: Record<string, string> = {};
    for (const item of items) {
      const result = await runner({
        source: item.source,
        inputs: item.inputs,
        candles,
        symbol: context.symbol,
        timeframe: requireTimeframe(context.timeframe),
        precision: context.precision,
        forexDay: context.forexDay,
      });
      // The chart changed while this was calculating.
      if (this.disposed || generation !== this.generation) break;
      if (result.ok) {
        const markers = result.strategy && result.drawing.overlay ? tradeMarkers(result.strategy.trades, times) : [];
        renders.push({ ...result.drawing, shapes: result.drawing.shapes.concat(markers), uid: item.uid, times });
      } else errors[item.uid] = `Line ${result.error.line}: ${result.error.message}`;
    }
    this.running = false;
    if (this.disposed) return;
    if (generation === this.generation) this.publish(renders, errors);
    if (this.dirty || generation !== this.generation) this.schedule();
  }

  dispose() {
    this.disposed = true;
    if (this.timer !== null) clearTimeout(this.timer);
    this.worker?.dispose();
  }
}
