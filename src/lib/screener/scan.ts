import { fetchCandles } from '@/lib/feed/api';
import { nextBarTime, requireTimeframe } from '@/lib/market/timeframes';
import { MarketError, type Candle, type CandleResponse } from '@/lib/market/types';
import { screenValues, type ScreenValues } from './screen';

export interface ScanResult {
  symbol: string;
  values: ScreenValues;
  source: string;
  script?: boolean;
}

export interface ScanOptions {
  symbols: string[];
  timeframe: string;
  signal: AbortSignal;
  /** Evaluates a script condition on completed bars. */
  condition?: (symbol: string, candles: Candle[]) => Promise<boolean>;
  onRow(row: ScanResult): void;
  onFailure(symbol: string, reason: string): void;
  onProgress(done: number, waiting: boolean): void;
  fetch?: typeof fetchCandles;
  wait?: (ms: number) => Promise<void>;
}

const PARALLEL = 3;
const BARS = 300;
const RETRIES = 3;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Reads each market in turn, a few at a time, waiting out rate limits. */
export async function scanMarkets(options: ScanOptions): Promise<void> {
  const { symbols, timeframe, signal } = options;
  const read = options.fetch ?? fetchCandles;
  const wait = options.wait ?? sleep;
  const tf = requireTimeframe(timeframe);
  let next = 0;
  let done = 0;

  const load = async (symbol: string): Promise<CandleResponse> => {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await read({ symbol, timeframe, limit: BARS, signal });
      } catch (error) {
        const limited = error instanceof MarketError && error.code === 'rate_limited' && (error.retryAfter ?? 5) <= 70;
        if (!limited || attempt >= RETRIES || signal.aborted) throw error;
        options.onProgress(done, true);
        await wait(((error as MarketError).retryAfter ?? 5) * 1000 + 250);
        if (signal.aborted) throw error;
      }
    }
  };

  const worker = async () => {
    while (next < symbols.length && !signal.aborted) {
      const symbol = symbols[next++];
      try {
        const response = await load(symbol);
        const candles = response.candles;
        if (candles.length < 2) throw new Error('Not enough data');
        let script: boolean | undefined;
        if (options.condition) {
          const now = Date.now() / 1000;
          script = await options.condition(symbol, candles.filter((c) => nextBarTime(c.time, tf) <= now));
        }
        if (!signal.aborted) options.onRow({ symbol, values: screenValues(candles), source: response.source, script });
      } catch (error) {
        if (!signal.aborted) options.onFailure(symbol, error instanceof Error ? error.message : 'Unavailable');
      }
      done += 1;
      if (!signal.aborted) options.onProgress(done, false);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
}
