import { fetchCandles, fetchHistoryStart } from '@/lib/feed/api';
import { MAX_BARS, PAGE_SIZE, type FeedInfo } from '@/lib/feed/ChartFeed';
import { mergeCandles } from '@/lib/market/candles';
import { nextBarTime, requireTimeframe, timeframeSeconds, type Timeframe } from '@/lib/market/timeframes';
import { MarketError, type Candle, type ProviderId } from '@/lib/market/types';

/** Bars wanted before the starting point, so indicators have history. */
const LOOKBACK = 400;
/** Load more once fewer than this many hidden bars remain. */
const AHEAD = 50;
/** Bars shown when replay has to start at the very beginning of a broker's history. */
const SHIFT_BARS = 100;

export interface ReplayListener {
  onReset(candles: Candle[]): void;
  /** Older bars were added before the first visible one; the view stays where it is. */
  onMerge(candles: Candle[]): void;
  /**
   * The broker has no bars at or before the chosen start, so replay begins at its
   * earliest bars instead. `now` is the new replay time, `firstBar` where history starts.
   */
  onShift?(now: number, firstBar: number): void;
  /**
   * The bar that is open at the replay time, built from finer bars that had closed by then.
   * `candles` is the closed history followed by it. Not a closed bar: it must not settle trades.
   */
  onForming?(candle: Candle, candles: Candle[]): void;
  /** Exactly one new bar was revealed. */
  onUpdate(candle: Candle, candles: Candle[]): void;
  onInfo(info: FeedInfo): void;
}

/** Finer intervals a developing bar can be built from, finest first. */
const BASE_IDS = ['1m', '5m', '15m', '1h', '4h', '1D'];
/** Most finer bars worth loading to build one developing bar. */
const MAX_BASE_BARS = 400;

/** The finest interval that divides `tf` evenly into at most `MAX_BASE_BARS` bars, or null. */
export function baseTimeframe(tf: Timeframe): Timeframe | null {
  const seconds = timeframeSeconds(tf);
  for (const id of BASE_IDS) {
    const base = requireTimeframe(id);
    const step = timeframeSeconds(base);
    if (step < seconds && seconds % step === 0 && seconds / step <= MAX_BASE_BARS) return base;
  }
  return null;
}

/** Combines finer bars into one bar opening at `time`. */
export function combineBars(time: number, bars: Candle[]): Candle | null {
  if (!bars.length) return null;
  let high = -Infinity;
  let low = Infinity;
  let volume = 0;
  for (const b of bars) {
    high = Math.max(high, b.high);
    low = Math.min(low, b.low);
    volume += b.volume ?? 0;
  }
  return { time, open: bars[0].open, high, low, close: bars[bars.length - 1].close, volume };
}

/** Number of bars that had fully closed by `now`. */
export function closedCount(candles: Candle[], tf: Timeframe, now: number): number {
  let low = 0;
  let high = candles.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (nextBarTime(candles[mid].time, tf) <= now) low = mid + 1;
    else high = mid;
  }
  return low;
}

/**
 * Historical data for one chart during replay. The full series stays inside this
 * object; listeners only ever receive bars that had closed by the replay time,
 * so neither the chart nor its indicators can see the future.
 */
export class ReplaySession {
  private all: Candle[] = [];
  private shown = -1;
  private now = 0;
  private source: ProviderId | undefined;
  private sourceSymbol = '';
  private aggregatedFrom: string | null = null;
  private caughtUp = false;
  private loadingAhead: Promise<void> | null = null;
  private hasOlder = false;
  private loadingOlder = false;
  /** Earliest clock time (seconds) at which a failed older page may be asked for again. */
  private olderRetryAt = 0;
  private disposed = false;
  /** Finer bars of the bar being formed, loaded once per bar and revealed only up to the replay time. */
  private base: { open: number; bars: Candle[] } | null = null;
  private forming: Candle | null = null;
  private formingToken = 0;
  readonly tf: Timeframe;

  constructor(
    private symbol: string,
    timeframe: string,
    private listener: ReplayListener,
    private fetch: typeof fetchCandles = fetchCandles,
    private clock: () => number = () => Date.now() / 1000,
    private earliest: (symbol: string, timeframe: string) => Promise<number | null> = fetchHistoryStart,
  ) {
    this.tf = requireTimeframe(timeframe);
  }

  dispose() {
    this.disposed = true;
  }

  /** Bars visible at the current replay time. */
  get visible(): Candle[] {
    return this.all.slice(0, Math.max(0, this.shown));
  }

  /** The newest visible bar. */
  get last(): Candle | null {
    return this.all[this.shown - 1] ?? null;
  }

  private async page(before: number | undefined, limit = PAGE_SIZE) {
    const response = await this.fetch({ symbol: this.symbol, timeframe: this.tf.id, limit, before });
    this.source = response.source;
    this.sourceSymbol = response.sourceSymbol;
    this.aggregatedFrom = response.aggregatedFrom;
    return response;
  }

  async load(now: number): Promise<void> {
    this.now = now;
    this.listener.onInfo({ status: 'connecting' });
    try {
      // Newest bars at or before the replay time, then older pages for lookback.
      let first = await this.page(Math.ceil(Math.min(now, this.clock())) + 1);
      // Nothing at or before the start: the broker's history for this interval
      // begins later. Ask where, rather than searching forward page by page.
      if (!closedCount(first.candles, this.tf, now)) {
        const start = await this.earliest(this.symbol, this.tf.id).catch(() => null);
        if (this.disposed) return;
        if (start !== null && start > now - timeframeSeconds(this.tf)) {
          const target = start + (SHIFT_BARS - 1) * timeframeSeconds(this.tf);
          const moved = Math.min(nextBarTime(target, this.tf), this.clock());
          if (moved > now) {
            this.now = moved;
            first = await this.page(Math.ceil(moved) + 1);
            if (closedCount(first.candles, this.tf, moved)) {
              this.listener.onShift?.(moved, start);
            } else {
              this.now = now;
            }
          }
        }
      }
      now = this.now;
      let candles = first.candles;
      let more = first.hasMore;
      while (more && closedCount(candles, this.tf, now) < LOOKBACK && candles.length < MAX_BARS) {
        const older = await this.page(candles[0].time);
        const fresh = older.candles.filter((c) => c.time < candles[0].time);
        if (!fresh.length) break;
        candles = fresh.concat(candles);
        more = older.hasMore;
      }
      if (this.disposed) return;
      this.all = candles;
      this.hasOlder = more;
      await this.extend();
      if (this.disposed) return;
      // Asked to start before the broker's history begins, the bars that exist
      // all lie after the chosen time. Start at the earliest of them rather than
      // refusing: the later bars stay hidden until stepped to.
      if (this.all.length && !closedCount(this.all, this.tf, this.now)) {
        const index = Math.min(this.all.length, SHIFT_BARS) - 1;
        const moved = Math.min(nextBarTime(this.all[index].time, this.tf), this.clock());
        if (moved > this.now && closedCount(this.all, this.tf, moved) > 0) {
          this.now = moved;
          this.listener.onShift?.(moved, this.all[0].time);
          await this.extend();
          if (this.disposed) return;
        }
      }
      this.shown = -1;
      this.render();
      void this.refreshForming();
      const count = closedCount(this.all, this.tf, this.now);
      this.listener.onInfo(
        count
          ? {
              status: 'historical', source: this.source, sourceSymbol: this.sourceSymbol,
              aggregatedFrom: this.aggregatedFrom, message: undefined,
            }
          : { status: 'unavailable', message: 'The provider has no bars this far back for this interval. Choose a later start or a larger timeframe.' },
      );
    } catch (error) {
      if (this.disposed) return;
      this.listener.onInfo({
        status: 'unavailable',
        message: error instanceof MarketError ? error.message : 'Could not load replay data',
      });
    }
  }

  /**
   * Loads one more page of history before the oldest bar, when the chart is
   * scrolled back to its left edge. Older bars are always in the past of the
   * replay time, so they can be shown at once.
   */
  async loadOlder(): Promise<void> {
    if (this.disposed || this.shown < 0 || !this.hasOlder || this.loadingOlder || !this.all.length) return;
    if (this.clock() < this.olderRetryAt) return;
    if (this.all.length >= MAX_BARS) {
      this.hasOlder = false;
      return;
    }
    this.loadingOlder = true;
    try {
      const first = this.all[0].time;
      const page = await this.page(first);
      if (this.disposed) return;
      const older = page.candles.filter((c) => c.time < first);
      if (older.length) {
        this.all = older.concat(this.all);
        // The bars already shown keep their place after the new ones.
        this.shown += older.length;
        this.listener.onMerge(this.visible);
      }
      this.hasOlder = page.hasMore && older.length > 0;
    } catch {
      // Rate limits and outages: try again on a later scroll, not in a tight loop.
      this.olderRetryAt = this.clock() + 5;
    } finally {
      this.loadingOlder = false;
    }
  }

  /** Loads further hidden bars, widening the window across market closures. */
  private extend(): Promise<void> {
    if (this.loadingAhead) return this.loadingAhead;
    const run = async () => {
      let span = timeframeSeconds(this.tf) * PAGE_SIZE * 0.9;
      while (!this.disposed && !this.caughtUp && this.all.length - closedCount(this.all, this.tf, this.now) < AHEAD) {
        const end = this.all.length ? this.all[this.all.length - 1].time : this.now;
        const before = Math.floor(end + span);
        const reachesPresent = before >= this.clock();
        const page = await this.page(reachesPresent ? undefined : before);
        const fresh = page.candles.filter((c) => c.time > end);
        if (reachesPresent) this.caughtUp = true;
        if (!fresh.length) {
          span *= 2;
          continue;
        }
        // A full page that starts after our end would leave a hole: look closer.
        if (page.candles[0].time > end && page.candles.length >= PAGE_SIZE && span > timeframeSeconds(this.tf) * 2) {
          span /= 2;
          this.caughtUp = false;
          continue;
        }
        this.all = mergeCandles(this.all, fresh);
      }
    };
    this.loadingAhead = run().finally(() => { this.loadingAhead = null; });
    return this.loadingAhead;
  }

  private render() {
    const count = closedCount(this.all, this.tf, this.now);
    if (count === this.shown) return;
    const forward = this.shown > 0 && count === this.shown + 1;
    this.shown = count;
    const bars = this.visible;
    if (forward) this.listener.onUpdate(bars[bars.length - 1], bars);
    else this.listener.onReset(bars);
  }

  /**
   * Shows the bar open at the replay time, developing as finer bars close, like a live chart.
   * It uses only finer bars that had closed by `now`, never the hidden rest of the bar.
   */
  private async refreshForming(): Promise<void> {
    const token = ++this.formingToken;
    const now = this.now;
    const next = this.all[closedCount(this.all, this.tf, now)];
    const base = baseTimeframe(this.tf);
    const stale = () => this.disposed || token !== this.formingToken;
    if (!next || !base || next.time > now) {
      if (this.forming) this.listener.onReset(this.visible);
      this.forming = null;
      return;
    }
    try {
      if (this.base?.open !== next.time) {
        const end = nextBarTime(next.time, this.tf);
        const response = await this.fetch({
          symbol: this.symbol, timeframe: base.id, limit: Math.ceil(timeframeSeconds(this.tf) / timeframeSeconds(base)) + 2, before: end,
        });
        if (stale()) return;
        this.base = { open: next.time, bars: response.candles.filter((c) => c.time >= next.time && c.time < end) };
      }
    } catch {
      // Without finer bars the chart simply waits for the bar to close.
      return;
    }
    if (stale() || !this.base) return;
    const seen = this.base.bars.filter((c) => nextBarTime(c.time, base) <= now);
    const candle = combineBars(next.time, seen);
    const had = this.forming !== null;
    this.forming = candle;
    if (candle) this.listener.onForming?.(candle, [...this.visible, candle]);
    else if (had) this.listener.onReset(this.visible);
  }

  seek(now: number) {
    this.now = now;
    if (this.shown < 0) return;
    this.render();
    void this.refreshForming();
    void this.extend().then(() => { if (!this.disposed) { this.render(); void this.refreshForming(); } }).catch(() => undefined);
  }

  /** Replay time at which the next bar closes, or null at the end of history. */
  async nextTime(): Promise<number | null> {
    await this.extend();
    const count = closedCount(this.all, this.tf, this.now);
    const next = this.all[count];
    if (!next) return null;
    const closes = nextBarTime(next.time, this.tf);
    // The bar still forming in real time is never revealed.
    return closes <= this.clock() ? closes : null;
  }

  /** Replay time that hides the newest visible bar. */
  previousTime(): number | null {
    const count = closedCount(this.all, this.tf, this.now);
    return count > 1 ? nextBarTime(this.all[count - 2].time, this.tf) : null;
  }
}
