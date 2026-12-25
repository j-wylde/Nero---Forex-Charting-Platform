import type { Candle } from '@/lib/market/types';
import { atr, swingPoints } from '../swings';
import { LOOKBACK } from '../zones';
import { selectNonOverlapping } from './select';
import type { AnalysisInput, Confidence, Finding, FindingState, Settings } from '../types';

const MIN_BARS = 30;
const MAX_POLE_BARS = 12;
const POLE_ATR = 3;
const MIN_FLAG = 5;
const MAX_FLAG = 20;
/** The flag's height may be at most this share of the pole. */
const MAX_FLAG_SHARE = 0.5;
/** The flag may poke above the pole's end by at most this many ATRs. */
const OVERSHOOT_ATR = 0.25;
/** A flag that retraced less than this share of the pole is a shallow one. */
const SHALLOW = 0.38;

/** Bull and bear flags: a sharp pole followed by a short, shallow pullback, found on closed bars. */
export function flagFindings(input: AnalysisInput, settings: Settings): Finding[] {
  const { candles } = input;
  if (candles.length < MIN_BARS) return [];
  const range14 = atr(candles, 14);
  const oldest = candles.length - LOOKBACK;
  const swings = swingPoints(candles, settings.swingStrength).filter((s) => s.index >= oldest);
  const out: Finding[] = [];
  for (const bull of [true, false]) {
    const side: Finding[] = [];
    // Mirrored space: every flag is a bull flag; a bear flag is read with prices negated.
    const dir = bull ? 1 : -1;
    const hi = (c: Candle) => (bull ? c.high : -c.low);
    const lo = (c: Candle) => (bull ? c.low : -c.high);
    const cl = (c: Candle) => dir * c.close;
    const peaks = swings.filter((s) => s.type === (bull ? 'high' : 'low'));
    const troughs = swings.filter((s) => s.type === (bull ? 'low' : 'high'));
    for (const end of peaks) {
      const atrP = range14[end.index];
      if (!(atrP > 0)) continue;
      const start = troughs
        .filter((t) => t.index < end.index && end.index - t.index <= MAX_POLE_BARS)
        .reduce<typeof end | null>((best, t) => (best === null || dir * t.price < dir * best.price ? t : best), null);
      if (!start) continue;
      const poleHigh = dir * end.price;
      const poleLow = dir * start.price;
      const pole = poleHigh - poleLow;
      if (!(pole >= POLE_ATR * atrP)) continue;
      const found = flagAfter(end.index, poleHigh, poleLow, pole, atrP);
      if (!found) continue;
      const retrace = (poleHigh - found.low) / pole;
      const real = (p: number) => dir * p;
      const endTime = candles[found.endIndex].time;
      const state: FindingState = found.state;
      side.push({
        id: `pattern:${bull ? 'bullFlag' : 'bearFlag'}:${start.time}`,
        model: 'pattern',
        kind: bull ? 'bullFlag' : 'bearFlag',
        direction: bull ? 'bullish' : 'bearish',
        startTime: start.time,
        endTime,
        levels: { high: Math.max(real(found.high), real(found.low)), low: Math.min(real(found.high), real(found.low)), poleStart: start.price, poleEnd: end.price },
        evidence: [start.time, end.time, candles[found.lowIndex].time, ...(state === 'mitigated' ? [endTime] : [])],
        reason: `A ${(pole / atrP).toFixed(1)} ATR ${bull ? 'rise' : 'fall'} from ${start.price} to ${end.price} in ${end.index - start.index} bars, then ${found.bars} bars of sideways drift that retraced ${(retrace * 100).toFixed(0)}% of it`
          + `${state === 'mitigated' ? `; a bar closed ${bull ? 'above' : 'below'} the flag, so the pattern is confirmed` : state === 'invalidated' ? '; price retraced past half of the pole, so it failed' : '; no close through the flag yet'}.`,
        ...confidence(state, retrace),
        state,
        lines: [
          { from: { time: start.time, price: start.price }, to: { time: end.time, price: end.price } },
          { from: { time: end.time, price: real(found.high) }, to: { time: endTime, price: real(found.high) } },
          { from: { time: end.time, price: real(found.low) }, to: { time: endTime, price: real(found.low) } },
        ],
      });
    }

    out.push(...selectNonOverlapping(side));

    /** Walks the bars after the pole's end: the flag grows until a close breaks it, fails it, or it stops being a flag. */
    function flagAfter(from: number, poleHigh: number, poleLow: number, pole: number, atrValue: number) {
      let high = Number.NEGATIVE_INFINITY;
      let low = Number.POSITIVE_INFINITY;
      let lowIndex = from + 1;
      for (let i = from + 1; i < candles.length; i += 1) {
        const bars = i - from - 1;
        if (bars >= MIN_FLAG) {
          if (cl(candles[i]) > high) return { state: 'mitigated' as FindingState, endIndex: i, high, low, lowIndex, bars };
          if (cl(candles[i]) < poleLow + 0.5 * pole) return { state: 'invalidated' as FindingState, endIndex: i, high, low, lowIndex, bars };
          if (bars >= MAX_FLAG) return null;
        }
        high = Math.max(high, hi(candles[i]));
        if (lo(candles[i]) < low) { low = lo(candles[i]); lowIndex = i; }
        if (high - low > MAX_FLAG_SHARE * pole || poleHigh - low > 0.5 * pole || high > poleHigh + OVERSHOOT_ATR * atrValue) return null;
      }
      const bars = candles.length - 1 - from;
      if (bars < MIN_FLAG) return null;
      return { state: 'fresh' as FindingState, endIndex: candles.length - 1, high, low, lowIndex, bars };
    }
  }
  return out.sort((a, b) => b.startTime - a.startTime);
}

function confidence(state: FindingState, retrace: number): { confidence: Confidence; confidenceWhy: string } {
  if (state === 'mitigated' && retrace < SHALLOW) return { confidence: 'high', confidenceWhy: `A bar closed through the flag and it retraced under ${SHALLOW * 100}% of the pole.` };
  if (state === 'fresh' && retrace < SHALLOW) return { confidence: 'medium', confidenceWhy: `Not yet broken; it retraced under ${SHALLOW * 100}% of the pole.` };
  return { confidence: 'low', confidenceWhy: state === 'invalidated' ? 'The flag failed.' : `The pullback retraced ${SHALLOW * 100}% or more of the pole.` };
}
