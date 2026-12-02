import { applyTick, LiveAggregator, mergeCandles } from '@/lib/market/candles';
import { marketState } from '@/lib/market/sessions';
import { findSymbol } from '@/lib/market/symbols';
import { nextBarTime, requireTimeframe, type Timeframe } from '@/lib/market/timeframes';
import { MarketError, type Candle, type CandleResponse, type DataStatus, type Tick } from '@/lib/market/types';
import { fetchCandles } from './api';
import { binanceTransport, derivTransport, sseTransport, type Connect } from './transports';

export const PAGE_SIZE = 600;
export const MAX_BARS = 50_000;

export interface FeedInfo {
  status: DataStatus;
  message?: string;
  source?: string;
  sourceSymbol?: string;
  aggregatedFrom?: string | null;
  /** Seconds the prices lag the market (a delayed plan). */
  delaySeconds?: number;
  pollSeconds?: number;
  hasMore?: boolean;
  loadingOlder?: boolean;
  /** Open time of the oldest bar loaded. */
  since?: number;
}

export interface FeedListener {
  /** Whole series replaced (first load). */
  onReset(candles: Candle[]): void;
  /** Bars changed in bulk: older page or reconciliation. */
  onMerge(candles: Candle[]): void;
  /** The newest bar changed or a new one opened. */
  onUpdate(candle: Candle, candles: Candle[]): void;
  onQuote(bid: number | null, ask: number | null): void;
  onInfo(info: FeedInfo): void;
}

export interface FeedDeps {
  fetchCandles: typeof fetchCandles;
  transport(response: CandleResponse, symbol: string): Connect | null;
  now(): number;
}

const defaultDeps: FeedDeps = {
  fetchCandles,
  transport: (response, symbol) => {
    if (response.live.kind === 'binance-ws') {
      return binanceTransport(response.sourceSymbol, response.nativeInterval);
    }
    if (response.live.kind === 'deriv-ws') {
      return derivTransport(response.sourceSymbol, response.nativeInterval);
    }
    if (response.live.kind === 'sse') return sseTransport(symbol, response.nativeInterval);
    return null;
  },
  now: () => Date.now(),
};

const RECONCILE_MS = 60_000;
const STALE_MS = 30_000;
const FALLBACK_POLL_SECONDS = 15;
/** How often to ask again whether a closed market has reopened. */
const CLOSED_RETRY_MS = 60_000;

/**
 * Owns one chart's data: initial history, older pages, the live connection,
 * reconnection and periodic reconciliation against provider history.
 */
export class ChartFeed {
  candles: Candle[] = [];
  private info: FeedInfo = { status: 'connecting' };
  private tf: Timeframe;
  private response: CandleResponse | null = null;
  private aggregator: LiveAggregator | null = null;
  private abort = new AbortController();
  private disconnect: (() => void) | null = null;
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private attempts = 0;
  private drops = 0;
  private lastAlive = 0;
  private disposed = false;

  constructor(
    private symbol: string,
    timeframe: string,
    private listener: FeedListener,
    private deps: FeedDeps = defaultDeps,
  ) {
    this.tf = requireTimeframe(timeframe);
  }

  async start(): Promise<void> {
    this.emit({ status: 'connecting', message: undefined });
    try {
      const response = await this.request({ limit: PAGE_SIZE });
      if (this.disposed) return;
      this.response = response;
      this.candles = response.candles;
      this.seed(response);
      this.listener.onReset(this.candles);
      this.emit({
        source: response.source,
        sourceSymbol: response.sourceSymbol,
        aggregatedFrom: response.aggregatedFrom,
        delaySeconds: response.delaySeconds,
        hasMore: response.hasMore,
        since: this.candles[0]?.time,
      });
      this.attempts = 0;
      this.startLive();
      // A short first page of daily bars usually means the broker's history ends
      // here: ask once, so the chart can say so without waiting for a scroll.
      if (response.source === 'deriv' && this.tf.unit === 'D' && response.hasMore && this.candles.length < PAGE_SIZE / 2 + 20) {
        void this.loadOlder();
      }
    } catch (error) {
      if (this.disposed) return;
      const failure = error instanceof MarketError ? error : new MarketError('upstream', 'Could not load market data');
      this.emit({ status: 'unavailable', message: failure.message });
      // Configuration and support errors will not fix themselves.
      if (failure.code === 'upstream' || failure.code === 'rate_limited') {
        const wait = failure.retryAfter ? failure.retryAfter * 1000 : this.backoff();
        this.schedule('retry', wait, () => void this.start());
      }
    }
  }

  async loadOlder(): Promise<void> {
    if (!this.response || !this.info.hasMore || this.info.loadingOlder || !this.candles.length) return;
    if (this.candles.length >= MAX_BARS) {
      this.emit({ hasMore: false });
      return;
    }
    this.emit({ loadingOlder: true });
    let cooldown = 0;
    try {
      const page = await this.request({ limit: PAGE_SIZE, before: this.candles[0].time });
      if (this.disposed) return;
      const older = page.candles.filter((c) => c.time < this.candles[0].time);
      if (older.length) {
        this.candles = older.concat(this.candles);
        this.listener.onMerge(this.candles);
      }
      this.emit({ hasMore: page.hasMore && older.length > 0, since: this.candles[0].time });
    } catch (error) {
      cooldown = error instanceof MarketError && error.retryAfter ? error.retryAfter * 1000 : 5000;
    }
    // Stay "loading" through a cooldown so scrolling cannot hammer the API.
    if (cooldown) this.schedule('older', cooldown, () => this.emit({ loadingOlder: false }));
    else if (!this.disposed) this.emit({ loadingOlder: false });
  }

  dispose(): void {
    this.disposed = true;
    this.abort.abort();
    this.stopLive();
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }

  private request(query: { limit: number; before?: number }) {
    return this.deps.fetchCandles({
      symbol: this.symbol,
      timeframe: this.tf.id,
      signal: this.abort.signal,
      ...query,
    });
  }

  private seed(response: CandleResponse) {
    this.aggregator = response.aggregatedFrom ? new LiveAggregator(this.tf, response.forming) : null;
  }

  private startLive() {
    const response = this.response;
    if (!response || this.disposed) return;
    if (response.live.kind === 'poll') return this.startPolling(response.live.seconds);
    const connect = this.deps.transport(response, this.symbol);
    if (!connect) return this.startPolling(FALLBACK_POLL_SECONDS);

    this.stopLive();
    this.lastAlive = this.deps.now();
    this.disconnect = connect({
      onOpen: () => {
        this.lastAlive = this.deps.now();
        this.emit({ status: this.liveStatus('live'), message: undefined });
        // Fill whatever was missed between the last request and this connection.
        if (this.drops > 0) void this.reconcile();
      },
      onAlive: () => {
        this.lastAlive = this.deps.now();
        this.attempts = 0;
        const status = this.liveStatus('live');
        if (this.info.status !== status) this.emit({ status, message: undefined });
      },
      onBar: (bar) => this.applyBar(bar),
      onTick: (tick) => this.applyQuote(tick),
      onDrop: () => this.handleDrop(),
      onMarketClosed: () => this.handleClosed(),
    });
    this.watch();
    this.schedule('reconcile', RECONCILE_MS, () => this.reconcileLoop());
  }

  private handleDrop() {
    if (this.disposed) return;
    this.stopLive();
    this.drops += 1;
    // A stream that never works (no streaming credentials, or a network that
    // blocks websockets) falls back to polling through the server.
    const kind = this.response?.live.kind;
    if ((kind === 'sse' || kind === 'deriv-ws') && this.attempts >= 3) {
      return this.startPolling(FALLBACK_POLL_SECONDS);
    }
    this.emit({ status: 'reconnecting', message: 'Live connection lost. Reconnecting.' });
    this.schedule('reconnect', this.backoff(), () => this.startLive());
  }

  private handleClosed() {
    if (this.disposed) return;
    this.stopLive();
    this.attempts = 0;
    this.emit({ status: 'closed', message: undefined });
    void this.reconcile();
    this.schedule('reconnect', CLOSED_RETRY_MS, () => this.startLive());
  }

  private startPolling(seconds: number) {
    this.stopLive();
    this.emit({ status: this.liveStatus('polling'), pollSeconds: seconds, message: undefined });
    const tick = async () => {
      const ok = await this.reconcile();
      if (this.disposed) return;
      this.emit(
        ok
          ? { status: this.liveStatus('polling'), message: undefined }
          : { status: 'historical', message: 'Updates are failing. Showing the last data received.' },
      );
      this.schedule('poll', seconds * 1000, tick);
    };
    this.schedule('poll', seconds * 1000, tick);
  }

  private async reconcileLoop() {
    await this.reconcile();
    if (this.disposed || !this.disconnect) return;
    this.schedule('reconcile', RECONCILE_MS, () => this.reconcileLoop());
  }

  /** Re-reads the newest bars so the chart matches provider history. */
  private async reconcile(): Promise<boolean> {
    if (!this.response || this.disposed) return false;
    try {
      const fresh = await this.request({ limit: this.reconcileSize() });
      if (this.disposed || !fresh.candles.length) return false;
      const first = fresh.candles[0].time;
      const newest = this.candles[this.candles.length - 1];
      // After a long outage the page may not reach back to what we have: reload.
      if (newest && first > nextBarTime(newest.time, this.tf) && fresh.hasMore) {
        this.candles = fresh.candles;
        this.seed(fresh);
        this.emit({ hasMore: true, since: this.candles[0].time });
        this.listener.onReset(this.candles);
        return true;
      }
      // A live bar may be newer than the response; keep it.
      const ahead = this.candles.filter((c) => c.time > fresh.candles[fresh.candles.length - 1].time);
      this.candles = mergeCandles(mergeCandles(this.candles, fresh.candles), ahead);
      this.seed(fresh);
      this.listener.onMerge(this.candles);
      return true;
    } catch {
      return false;
    }
  }

  /** Never large enough to ask for the whole history again. */
  private reconcileSize(): number {
    const newest = this.candles[this.candles.length - 1];
    if (!newest) return PAGE_SIZE;
    const gap = (this.deps.now() / 1000 - newest.time) / Math.max(1, nextBarTime(newest.time, this.tf) - newest.time);
    return Math.min(PAGE_SIZE - 1, Math.max(3, Math.ceil(gap) + 3));
  }

  private applyBar(part: Candle) {
    const bar = this.aggregator ? this.aggregator.push(part) : part;
    if (bar) this.push(bar);
  }

  private applyQuote(tick: Tick) {
    if (tick.bid !== null || tick.ask !== null) this.listener.onQuote(tick.bid, tick.ask);
    if (!Number.isFinite(tick.price)) return;
    const last = this.candles[this.candles.length - 1];
    if (!last) return;
    // Where the trading day starts the evening before, a late price belongs to
    // the next day's bar.
    const roundTheClock = findSymbol(this.symbol)?.category === 'crypto';
    const shift = roundTheClock ? 0 : (this.response?.sessionShift ?? 0);
    const placed = shift ? { ...tick, time: tick.time + shift } : tick;
    // A price at the Friday close must not open a Saturday bar.
    if (shift && new Date(placed.time * 1000).getUTCDay() === 6) return;
    const bar = applyTick(last, placed, this.tf, Boolean(this.response?.aggregatedFrom));
    if (!bar) return;
    const opened = bar.time !== last.time;
    this.push(bar);
    if (opened) this.schedule('reconcile', 2000, () => this.reconcileLoop());
  }

  private push(bar: Candle) {
    const last = this.candles[this.candles.length - 1];
    if (last && bar.time < last.time) return;
    if (last && bar.time === last.time) this.candles[this.candles.length - 1] = bar;
    else this.candles.push(bar);
    this.listener.onUpdate(bar, this.candles);
  }

  /** Reconnects a socket that has gone silent while its market is open. */
  private watch() {
    this.schedule('watch', 5000, () => {
      if (!this.disconnect) return;
      const category = findSymbol(this.symbol)?.category ?? 'forex';
      const state = marketState(category, this.deps.now() / 1000);
      if (state === 'open' && this.deps.now() - this.lastAlive > STALE_MS) return this.handleDrop();
      const status = this.liveStatus('live');
      if (this.info.status !== status && (status === 'closed' || this.info.status === 'closed')) {
        this.emit({ status });
      }
      this.watch();
    });
  }

  private liveStatus(active: 'live' | 'polling'): DataStatus {
    const category = findSymbol(this.symbol)?.category ?? 'forex';
    return marketState(category, this.deps.now() / 1000) === 'closed' ? 'closed' : active;
  }

  private stopLive() {
    this.disconnect?.();
    this.disconnect = null;
    for (const key of ['watch', 'reconcile', 'poll', 'reconnect']) this.clear(key);
  }

  private backoff(): number {
    this.attempts += 1;
    const base = Math.min(30_000, 1000 * 2 ** (this.attempts - 1));
    return base + Math.random() * 500;
  }

  private schedule(key: string, ms: number, run: () => void) {
    this.clear(key);
    if (!this.disposed) this.timers.set(key, setTimeout(run, ms));
  }

  private clear(key: string) {
    clearTimeout(this.timers.get(key));
    this.timers.delete(key);
  }

  private emit(patch: Partial<FeedInfo>) {
    this.info = { ...this.info, ...patch };
    if (!this.disposed) this.listener.onInfo(this.info);
  }
}
