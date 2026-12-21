import type { Candle } from '@/lib/market/types';
import { atr } from './swings';
import type { AnalysisInput, Direction, Finding, FindingState, Settings } from './types';

/** Zone modules look at the newest bars only, so a long history stays cheap. */
export const LOOKBACK = 1000;
const MIN_BARS = 20;
const IMPULSE_ATR = 1.5;
const BASE_ATR = 0.6;
const MAX_BASE = 3;

export type Side = 'support' | 'resistance';

export interface ZoneTrack {
  state: FindingState;
  /** Index of the bar that closed through the far side, or null. */
  invalidatedAt: number | null;
}

/**
 * Follows a zone from bar `from` onward. A support zone (demand, bullish block or gap) is
 * `tested` when price trades back to `touch`, `mitigated` when a wick reaches the far edge,
 * and `invalidated` when a bar CLOSES beyond the far edge. A resistance zone mirrors this.
 */
export function trackZone(candles: Candle[], from: number, side: Side, top: number, bottom: number, touch: number): ZoneTrack {
  let state: FindingState = 'fresh';
  for (let k = from; k < candles.length; k += 1) {
    const c = candles[k];
    if (side === 'support') {
      if (c.close < bottom) return { state: 'invalidated', invalidatedAt: k };
      if (c.low <= bottom) state = 'mitigated';
      else if (c.low <= touch && state === 'fresh') state = 'tested';
    } else {
      if (c.close > top) return { state: 'invalidated', invalidatedAt: k };
      if (c.high >= top) state = 'mitigated';
      else if (c.high >= touch && state === 'fresh') state = 'tested';
    }
  }
  return { state, invalidatedAt: null };
}

export const sideOf = (direction: Direction): Side => (direction === 'bullish' ? 'support' : 'resistance');

/**
 * Supply and demand: a base of one to three quiet bars (each under 0.6 x ATR tall) that a
 * strong bar (body at least 1.5 x ATR) leaves by closing beyond the base. The zone is the
 * base's high to low.
 */
export function zoneFindings(input: AnalysisInput, _settings: Settings): Finding[] {
  const { candles } = input;
  if (candles.length < MIN_BARS) return [];
  const range14 = atr(candles, 14);
  const out: Finding[] = [];
  for (let j = Math.max(1, candles.length - LOOKBACK); j < candles.length; j += 1) {
    const unit = range14[j - 1];
    const impulse = candles[j];
    if (!(unit > 0) || Math.abs(impulse.close - impulse.open) < IMPULSE_ATR * unit) continue;
    let first = j;
    while (first > 0 && j - first < MAX_BASE && candles[first - 1].high - candles[first - 1].low < BASE_ATR * unit) first -= 1;
    if (first === j) continue;
    const base = candles.slice(first, j);
    const top = Math.max(...base.map((c) => c.high));
    const bottom = Math.min(...base.map((c) => c.low));
    const direction: Direction = impulse.close > impulse.open && impulse.close > top ? 'bullish' : impulse.close < impulse.open && impulse.close < bottom ? 'bearish' : 'neutral';
    if (direction === 'neutral') continue;
    const side = sideOf(direction);
    const track = trackZone(candles, j + 1, side, top, bottom, side === 'support' ? top : bottom);
    const kind = direction === 'bullish' ? 'demand' : 'supply';
    out.push({
      id: `sd:${kind}:${base[0].time}`,
      model: 'sd',
      kind,
      direction,
      startTime: base[0].time,
      endTime: track.invalidatedAt === null ? candles[candles.length - 1].time : candles[track.invalidatedAt].time,
      levels: { top, bottom },
      evidence: [...base.map((c) => c.time), impulse.time],
      reason: `${base.length} quiet bar${base.length > 1 ? 's' : ''} (each under ${BASE_ATR} x ATR) were left by a ${direction} bar with a body of at least ${IMPULSE_ATR} x ATR.`,
      confidence: 'medium',
      confidenceWhy: `Base bars under ${BASE_ATR} x ATR(14) and an impulse body of at least ${IMPULSE_ATR} x ATR(14).`,
      state: track.state,
    });
  }
  return out;
}
