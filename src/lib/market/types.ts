/** All timestamps are UNIX seconds, UTC. */
export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  /** Provider-reported volume. Forex providers report tick counts, not traded size. */
  volume: number;
}

export type ProviderId = 'binance' | 'deriv' | 'capital' | 'tickstream' | 'mt' | 'biquote' | 'fastforex';

export type Category =
  | 'forex' | 'metals' | 'indices' | 'commodities' | 'crypto' | 'stocks' | 'etfs'
  /** Deriv's simulated indices, which trade around the clock. */
  | 'synthetics'
  /** Exchange-traded futures with no spot or CFD equivalent, such as Treasury notes. */
  | 'futures';

/** How fresh the data on screen is. Shown to the user on every chart. */
export type DataStatus =
  | 'connecting'
  | 'live'
  | 'polling'
  | 'closed'
  | 'reconnecting'
  | 'historical'
  | 'unavailable';

export type LiveMode =
  /** Browser connects straight to a public, keyless websocket. */
  | { kind: 'binance-ws' }
  /** Browser connects straight to Deriv's public, keyless websocket. */
  | { kind: 'deriv-ws' }
  /** Server relays a keyed broker's stream as server-sent events. */
  | { kind: 'sse' }
  /** Client re-requests the latest bars on a fixed interval. */
  | { kind: 'poll'; seconds: number };

export interface CandleResponse {
  candles: Candle[];
  source: ProviderId;
  /** Provider's own symbol, e.g. BTCUSDT. Shown so substitutions are never hidden. */
  sourceSymbol: string;
  /** True when older history can be requested with `before`. */
  hasMore: boolean;
  /** Set when bars were built from a smaller provider interval. */
  aggregatedFrom: string | null;
  /** Provider-interval bars making up the newest aggregated bar, used to seed live updates. */
  forming: Candle[];
  /** Provider interval code to subscribe to for live bars. */
  nativeInterval: string;
  live: LiveMode;
  /** Count of provider rows rejected for being malformed. */
  rejected: number;
  /**
   * Seconds added to a live price's time to find its daily bar, for brokers
   * whose trading day starts the evening before.
   */
  sessionShift?: number;
  /** Seconds the prices lag the market, set when the plan only gives delayed data. */
  delaySeconds?: number;
}

export interface Quote {
  symbol: string;
  price: number | null;
  /** Change versus the provider's previous close (24h rolling for crypto). */
  change: number | null;
  changePercent: number | null;
  bid: number | null;
  ask: number | null;
  source: ProviderId | null;
  error?: string;
}

export interface Tick {
  time: number;
  price: number;
  bid: number | null;
  ask: number | null;
}

export type MarketErrorCode =
  | 'bad_request'
  | 'not_configured'
  | 'unsupported'
  | 'rate_limited'
  | 'upstream'
  | 'forbidden'
  | 'no_data';

export class MarketError extends Error {
  constructor(
    public code: MarketErrorCode,
    message: string,
    public retryAfter?: number,
  ) {
    super(message);
    this.name = 'MarketError';
  }
}
