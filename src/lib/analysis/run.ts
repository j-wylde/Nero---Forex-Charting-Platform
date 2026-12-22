import type { Candle } from '@/lib/market/types';
import type { Timeframe } from '@/lib/market/timeframes';
import { timeframeSeconds } from '@/lib/market/timeframes';
import { closedCount } from '@/lib/replay/session';
import { analyse, MIN_BARS } from './engine';
import type { Analysis, Settings } from './types';

/**
 * The bars that had fully closed by `now` (UTC seconds). The newest bar is still forming while
 * `now` is inside it, and is never analysed. In replay `now` is the replay clock, so only bars
 * the person can see are used.
 */
export function closedBars(bars: readonly Candle[], tf: Timeframe, now: number): Candle[] {
  return bars.slice(0, closedCount(bars as Candle[], tf, now));
}

/** Changes when a bar closes or a closed bar is corrected; never when only the forming bar moves. */
export function closedKey(closed: readonly Candle[]): string {
  const last = closed[closed.length - 1];
  return last ? `${closed.length}:${last.time}:${last.close}:${last.high}:${last.low}` : '0';
}

export type AnalysisStatus = 'idle' | 'analysing' | 'ready' | 'empty' | 'error' | 'nodata' | 'toofew';

export interface RunInput {
  candles: readonly Candle[];
  timeframe: Timeframe;
  now: number;
  forexDay: boolean;
  settings: Settings;
}

export interface RunResult {
  status: AnalysisStatus;
  analysis: Analysis | null;
  closed: number;
  message?: string;
}

/** Runs the engine over the closed bars only and names the state the panel should show. */
export function runAnalysis({ candles, timeframe, now, forexDay, settings }: RunInput): RunResult {
  if (!candles.length) return { status: 'nodata', analysis: null, closed: 0 };
  const closed = closedBars(candles, timeframe, now);
  if (closed.length < MIN_BARS) return { status: 'toofew', analysis: null, closed: closed.length };
  try {
    const analysis = analyse({ candles: closed, timeframeSeconds: timeframeSeconds(timeframe), forexDay }, settings);
    return { status: analysis.findings.length ? 'ready' : 'empty', analysis, closed: closed.length };
  } catch (error) {
    return { status: 'error', analysis: null, closed: closed.length, message: error instanceof Error ? error.message : 'The analysis failed' };
  }
}
