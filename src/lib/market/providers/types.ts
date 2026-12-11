import type { Candle, LiveMode, ProviderId, Quote, Tick } from '../types';
import type { Timeframe } from '../timeframes';

/** One live update relayed from a broker; heartbeats show the link is alive. */
export type StreamEvent = { bar: Candle } | { tick: Tick } | 'heartbeat';

/** A provider interval code and the timeframe it represents. */
export interface NativeInterval {
  code: string;
  timeframe: string;
}

export interface FetchBarsParams {
  symbol: string;
  interval: string;
  limit: number;
  /** Return only bars that opened strictly before this time. */
  before?: number;
}

export interface FetchBarsResult {
  bars: Candle[];
  /** False when the provider has nothing older. */
  hasMore: boolean;
}

export interface ProviderSymbol {
  id: string;
  code: string;
}

export interface MarketDataProvider {
  id: ProviderId;
  label: string;
  /** Environment variable names that must be set, if any. */
  requiresKey: boolean;
  isConfigured(): boolean;
  intervals: readonly NativeInterval[];
  maxBarsPerRequest: number;
  liveMode(): LiveMode;
  fetchBars(params: FetchBarsParams): Promise<FetchBarsResult>;
  fetchQuotes(symbols: ProviderSymbol[]): Promise<Quote[]>;
  /**
   * Open time (seconds) of the oldest bar the broker holds for an interval, found
   * without paging through the history. Null when it cannot be told.
   */
  earliestBar?(symbol: string, interval: string): Promise<number | null>;
  /**
   * The oldest bars on offer are where the broker's history window starts, not
   * where the market began, so a period cut off there is not shown.
   */
  windowedHistory?: boolean;
  /** Seconds that move a live price into the right trading day (see CandleResponse). */
  sessionShift?: number;
  /**
   * Like `sessionShift`, for brokers whose trading day differs from market to market
   * or terminal to terminal. Wins over `sessionShift` when it gives a number.
   */
  sessionShiftFor?(code: string): number | undefined;
  /** Seconds the data lags the market on the configured plan, if it does. */
  delaySeconds?(): number;
  /** Only providers relayed through the server implement this. */
  stream?(symbol: string, interval: string, signal: AbortSignal): AsyncGenerator<StreamEvent>;
}

/** Picks the largest provider interval that divides evenly into the target. */
export function pickInterval(
  intervals: readonly NativeInterval[],
  target: Timeframe,
  parse: (id: string) => Timeframe,
  seconds: (tf: Timeframe) => number,
): { interval: NativeInterval; exact: boolean } | null {
  const exact = intervals.find((i) => i.timeframe === target.id);
  if (exact) return { interval: exact, exact: true };

  if (target.unit === 'M') {
    const months = intervals.filter((i) => {
      const tf = parse(i.timeframe);
      return tf.unit === 'M' && target.count % tf.count === 0;
    });
    // Without a monthly interval, months are rolled up from daily bars.
    const best = months.sort((a, b) => parse(b.timeframe).count - parse(a.timeframe).count)[0]
      ?? intervals.find((i) => i.timeframe === '1D');
    return best ? { interval: best, exact: false } : null;
  }

  const usable = intervals.filter((i) => {
    const tf = parse(i.timeframe);
    if (tf.unit === 'M' || tf.unit === 'W') return false;
    // Multi-day and multi-week bars are built from daily bars.
    if (target.unit === 'W' || target.unit === 'D') return tf.id === '1D';
    if (tf.unit === 'D') return false;
    return seconds(target) % seconds(tf) === 0;
  });
  if (!usable.length) return null;
  const best = usable.reduce((a, b) => (seconds(parse(b.timeframe)) > seconds(parse(a.timeframe)) ? b : a));
  return { interval: best, exact: false };
}
