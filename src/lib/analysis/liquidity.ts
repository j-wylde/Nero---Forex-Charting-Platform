import { atr, swingPoints } from './swings';
import { LOOKBACK, trackZone } from './zones';
import type { AnalysisInput, Finding, Settings } from './types';

/** Two swing points count as equal when they are within this many ATRs of each other. */
const EQUAL_ATR = 0.1;

/**
 * Equal highs and equal lows (liquidity resting above and below), and sweeps: a bar whose
 * wick trades beyond such a level and whose close is back inside it. Only the first bar to
 * trade beyond a level is judged, so a level that was closed through is not a sweep.
 */
export function liquidityFindings(input: AnalysisInput, settings: Settings): Finding[] {
  const { candles } = input;
  const range14 = atr(candles, 14);
  const oldest = candles.length - LOOKBACK;
  const swings = swingPoints(candles, settings.swingStrength).filter((s) => s.index >= oldest);
  const lastTime = candles.length ? candles[candles.length - 1].time : 0;
  const out: Finding[] = [];

  for (const type of ['high', 'low'] as const) {
    const list = swings.filter((s) => s.type === type);
    for (let k = 1; k < list.length; k += 1) {
      const a = list[k - 1];
      const b = list[k];
      if (!(Math.abs(a.price - b.price) <= EQUAL_ATR * range14[b.index])) continue;
      const level = type === 'high' ? Math.max(a.price, b.price) : Math.min(a.price, b.price);
      const track = trackZone(candles, b.index + 1, type === 'high' ? 'resistance' : 'support', level, level, level);

      let beyond = -1;
      for (let i = b.index + 1; i < candles.length; i += 1) {
        if (type === 'high' ? candles[i].high > level : candles[i].low < level) {
          beyond = i;
          break;
        }
      }
      out.push({
        id: `smc:${type === 'high' ? 'equalHighs' : 'equalLows'}:${a.time}`,
        model: 'smc',
        kind: type === 'high' ? 'equalHighs' : 'equalLows',
        direction: 'neutral',
        startTime: a.time,
        endTime: beyond < 0 ? lastTime : candles[beyond].time,
        levels: { level },
        evidence: [a.time, b.time],
        reason: `Two swing ${type}s within ${EQUAL_ATR} x ATR of each other leave ${type === 'high' ? 'buy-side' : 'sell-side'} liquidity at ${level}.`,
        confidence: 'medium',
        confidenceWhy: `Swing points within ${EQUAL_ATR} x ATR(14).`,
        state: track.state,
      });

      if (beyond >= 0) {
        const bar = candles[beyond];
        const back = type === 'high' ? bar.close <= level : bar.close >= level;
        if (back) {
          out.push({
            id: `smc:sweep:${bar.time}`,
            model: 'smc',
            kind: 'sweep',
            direction: type === 'high' ? 'bearish' : 'bullish',
            startTime: bar.time,
            endTime: bar.time,
            levels: { level },
            evidence: [a.time, b.time, bar.time],
            reason: `A wick took the ${type === 'high' ? 'equal highs' : 'equal lows'} at ${level} and the bar closed back inside.`,
            confidence: 'medium',
            confidenceWhy: 'Wick beyond the level with a close back inside it.',
            state: 'fresh',
          });
        }
      }
    }
  }
  return out;
}
