import { findSymbol } from '@/lib/market/symbols';
import { nextBarTime, requireTimeframe } from '@/lib/market/timeframes';
import type { Candle } from '@/lib/market/types';
import type { RunRequest } from '@/lib/script/run';
import { activePane } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';

/** The selected chart's market and its completed bars, ready for a script run. */
export function chartRequest(): Omit<RunRequest, 'source' | 'inputs'> {
  const { chart } = useWorkspace.getState();
  const market = findSymbol(chart.symbol)!;
  const timeframe = requireTimeframe(chart.timeframe);
  const now = Date.now() / 1000;
  const bars: readonly Candle[] = activePane().controller?.bars ?? [];
  return {
    candles: bars.filter((c) => nextBarTime(c.time, timeframe) <= now),
    symbol: chart.symbol,
    timeframe,
    precision: market.precision,
    forexDay: market.category !== 'crypto' && market.category !== 'synthetics',
  };
}

export const isStrategySource = (source: string) => /^\s*strategy\s*\(/m.test(source);
