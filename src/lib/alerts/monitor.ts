import type { Drawing } from '@/lib/drawings/model';
import { findSymbol } from '@/lib/market/symbols';
import { requireTimeframe } from '@/lib/market/timeframes';
import type { Candle } from '@/lib/market/types';
import { evaluateAlert, type Observation } from './engine';
import type { Alert } from './model';

export interface Source {
  /** Bars received so far; empty while loading or unavailable. */
  candles(): Candle[];
  dispose(): void;
}

export interface MonitorDeps {
  alerts(): Alert[];
  /** Bars a chart on screen already has, so nothing is downloaded twice. */
  onScreen(symbol: string, timeframe: string): Candle[] | null;
  watch(symbol: string, timeframe: string): Source;
  drawing(symbol: string, id: string): Drawing | undefined;
  /** Per bar results of a script condition, or an explanation of why it failed. */
  script(alert: Alert, candles: Candle[]): Promise<boolean[] | string>;
  fire(alert: Alert, bar: number, price: number, now: number): void;
  expire(alert: Alert): void;
  /** Stops an alert that can no longer be checked. */
  suspend(alert: Alert, reason: string): void;
  now(): number;
}

/** Scripts are heavier than other conditions, so they are checked less often. */
const SCRIPT_EVERY = 5000;

/** Checks every active alert against current data. Call `tick` about once a second. */
export class AlertMonitor {
  private sources = new Map<string, Source>();
  private seen = new Map<string, { key: string; observation?: Observation }>();
  private scripts = new Map<string, { at: number; stamp: string }>();
  private busy = false;
  private disposed = false;

  constructor(private deps: MonitorDeps) {}

  async tick(): Promise<void> {
    if (this.busy || this.disposed) return;
    this.busy = true;
    try {
      await this.check();
    } finally {
      this.busy = false;
    }
  }

  private async check() {
    const now = this.deps.now();
    const active: Alert[] = [];
    for (const alert of this.deps.alerts()) {
      if (alert.status !== 'active') continue;
      if (alert.expiresAt !== null && now >= alert.expiresAt) this.deps.expire(alert);
      else active.push(alert);
    }

    const needed = new Set<string>();
    const bars = new Map<string, Candle[]>();
    for (const { symbol, timeframe } of active) {
      const key = `${symbol}|${timeframe}`;
      if (bars.has(key)) continue;
      const shown = this.deps.onScreen(symbol, timeframe);
      if (shown) {
        bars.set(key, shown);
        continue;
      }
      needed.add(key);
      let source = this.sources.get(key);
      if (!source) this.sources.set(key, (source = this.deps.watch(symbol, timeframe)));
      bars.set(key, source.candles());
    }
    for (const [key, source] of this.sources) {
      if (needed.has(key)) continue;
      source.dispose();
      this.sources.delete(key);
    }
    const ids = new Set(active.map((a) => a.id));
    for (const id of this.seen.keys()) if (!ids.has(id)) this.seen.delete(id);

    for (const alert of active) {
      const candles = bars.get(`${alert.symbol}|${alert.timeframe}`)!;
      if (!candles.length) continue;
      const condition = alert.condition;
      // An edited condition starts with a clean memory.
      const key = JSON.stringify([condition, alert.symbol, alert.timeframe]);
      let memory = this.seen.get(alert.id);
      if (!memory || memory.key !== key) this.seen.set(alert.id, (memory = { key }));

      let drawing: Drawing | undefined;
      let triggered: boolean[] | undefined;
      let input = candles;
      if (condition.kind === 'drawing') {
        drawing = this.deps.drawing(alert.symbol, condition.drawingId);
        if (!drawing) {
          this.deps.suspend(alert, 'the line it was watching has been deleted');
          continue;
        }
      }
      if (condition.kind === 'script') {
        const last = candles[candles.length - 1];
        const stamp = `${candles.length}|${last.time}|${last.close}`;
        const previous = this.scripts.get(alert.id);
        if (previous && (previous.stamp === stamp || now - previous.at < SCRIPT_EVERY)) continue;
        this.scripts.set(alert.id, { at: now, stamp });
        // The script sees a copy, so live updates cannot change it midway.
        input = candles.slice(-5000);
        const result = await this.deps.script(alert, input);
        if (this.disposed) return;
        if (typeof result === 'string') {
          this.deps.suspend(alert, result);
          continue;
        }
        triggered = result;
      }

      const market = findSymbol(alert.symbol)!;
      const { fired, seen } = evaluateAlert(
        alert,
        { candles: input, tf: requireTimeframe(alert.timeframe), now, forexDay: market.category !== 'crypto', drawing, triggered },
        memory.observation,
      );
      memory.observation = seen;
      if (fired) this.deps.fire(alert, fired.bar, fired.price, now);
    }
  }

  dispose() {
    this.disposed = true;
    for (const source of this.sources.values()) source.dispose();
    this.sources.clear();
  }
}
