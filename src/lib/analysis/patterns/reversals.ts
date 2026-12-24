import type { Candle } from '@/lib/market/types';
import { atr, swingPoints, type Swing } from '../swings';
import { LOOKBACK } from '../zones';
import type { AnalysisInput, Confidence, Finding, FindingState, Settings } from '../types';
import { firstCloseBeyond, fitLine, priceAt } from './geometry';

const MIN_BARS = 30;
/** Peaks of a double or triple top count as level when within this many ATRs of each other. */
const LEVEL_ATR = 0.5;
/** The valley between two peaks must be at least this many ATRs deep. */
const VALLEY_ATR = 1.5;
const MIN_GAP = 5;
const MAX_GAP = 80;
const HEAD_ATR = 0.5;
const SHOULDER_ATR = 1;
const MAX_HS_BARS = 120;
/** A close this many ATRs beyond the pattern's extreme means it failed. */
const FAIL_ATR = 0.5;

/** Chart patterns where price turns back: double and triple tops and bottoms, head and shoulders. */
export function reversalFindings(input: AnalysisInput, settings: Settings): Finding[] {
  const { candles } = input;
  if (candles.length < MIN_BARS) return [];
  const range14 = atr(candles, 14);
  const oldest = candles.length - LOOKBACK;
  const swings = swingPoints(candles, settings.swingStrength).filter((s) => s.index >= oldest);
  const out: Finding[] = [];
  for (const top of [true, false]) {
    scan(candles, range14, swings.filter((s) => s.type === (top ? 'high' : 'low')), top, out);
  }
  return out.sort((a, b) => b.startTime - a.startTime);
}

function scan(candles: Candle[], range14: number[], list: Swing[], top: boolean, out: Finding[]): void {
  // Work in a space where the pattern is always a top: bottoms are mirrored by `dir`.
  const dir = top ? 1 : -1;
  const peakP = (c: Candle) => (top ? c.high : -c.low);
  const troughP = (c: Candle) => (top ? c.low : -c.high);
  const closeP = (c: Candle) => dir * c.close;
  const lastTime = candles[candles.length - 1].time;

  /** The lowest trough (in mirrored space) strictly between two bar indexes, with its bar. */
  const valley = (from: number, to: number) => {
    let best = Number.POSITIVE_INFINITY;
    let at = from + 1;
    for (let i = from + 1; i < to; i += 1) {
      const v = troughP(candles[i]);
      if (v < best) { best = v; at = i; }
    }
    return { p: best, index: at };
  };

  /** The first bar after `from` that ends the pattern: a close through the neckline or beyond the extreme. */
  const outcome = (from: number, necklineAt: (time: number) => number, extremeP: number, atrValue: number) => {
    const broke = firstCloseBeyond(candles, from, top ? 'below' : 'above', necklineAt);
    let failed = -1;
    for (let i = from; i < candles.length; i += 1) {
      if (closeP(candles[i]) > extremeP + FAIL_ATR * atrValue) { failed = i; break; }
    }
    if (broke >= 0 && (failed < 0 || broke < failed)) return { state: 'mitigated' as FindingState, index: broke };
    if (failed >= 0) return { state: 'invalidated' as FindingState, index: failed };
    return { state: 'fresh' as FindingState, index: -1 };
  };

  const used = new Set<number>(); // peaks already part of a triple
  const real = (p: number) => dir * p;

  // Triples first, so the pairs inside one are not also reported as doubles.
  for (let k = 2; k < list.length; k += 1) {
    const [a, b, c] = [list[k - 2], list[k - 1], list[k]];
    const atrC = range14[c.index];
    if (!(atrC > 0) || b.index - a.index < MIN_GAP || c.index - b.index < MIN_GAP || c.index - a.index > 2 * MAX_GAP) continue;
    const peaks = [dir * a.price, dir * b.price, dir * c.price];
    if (Math.max(...peaks) - Math.min(...peaks) > LEVEL_ATR * atrC) continue;
    const v1 = valley(a.index, b.index);
    const v2 = valley(b.index, c.index);
    const lowPeak = Math.min(...peaks);
    if (lowPeak - v1.p < VALLEY_ATR * atrC || lowPeak - v2.p < VALLEY_ATR * atrC) continue;
    const neckP = Math.min(v1.p, v2.p);
    const result = outcome(c.index + 1, () => real(neckP), Math.max(...peaks), atrC);
    const spread = Math.max(...peaks) - Math.min(...peaks);
    used.add(a.index); used.add(b.index); used.add(c.index);
    out.push(build({
      kind: top ? 'tripleTop' : 'tripleBottom', top, startTime: a.time, candles, lastTime, result, neckline: real(neckP),
      extreme: real(Math.max(...peaks)), evidence: [a.time, candles[v1.index].time, b.time, candles[v2.index].time, c.time],
      spread, limit: LEVEL_ATR * atrC, atrValue: atrC, lineFrom: { time: a.time }, flat: real(neckP),
      reason: `Three swing ${top ? 'highs' : 'lows'} at ${real(Math.max(...peaks))} (within ${LEVEL_ATR} x ATR of each other) with the lowest pullback at ${real(neckP)}`,
    }));
  }

  for (let k = 1; k < list.length; k += 1) {
    const [a, b] = [list[k - 1], list[k]];
    if (used.has(a.index) && used.has(b.index)) continue;
    const atrB = range14[b.index];
    const gap = b.index - a.index;
    if (!(atrB > 0) || gap < MIN_GAP || gap > MAX_GAP) continue;
    const spread = Math.abs(dir * a.price - dir * b.price);
    if (spread > LEVEL_ATR * atrB) continue;
    const v = valley(a.index, b.index);
    const lowPeak = Math.min(dir * a.price, dir * b.price);
    if (lowPeak - v.p < VALLEY_ATR * atrB) continue;
    const extremeP = Math.max(dir * a.price, dir * b.price);
    const result = outcome(b.index + 1, () => real(v.p), extremeP, atrB);
    out.push(build({
      kind: top ? 'doubleTop' : 'doubleBottom', top, startTime: a.time, candles, lastTime, result, neckline: real(v.p), extreme: real(extremeP),
      evidence: [a.time, candles[v.index].time, b.time], spread, limit: LEVEL_ATR * atrB, atrValue: atrB, lineFrom: { time: a.time }, flat: real(v.p),
      reason: `Two swing ${top ? 'highs' : 'lows'} at ${real(extremeP)} (${spread.toFixed(4)} apart, limit ${LEVEL_ATR} x ATR) with a ${top ? 'pullback' : 'bounce'} to ${real(v.p)} between them`,
    }));
  }

  for (let k = 2; k < list.length; k += 1) {
    const [l, h, r] = [list[k - 2], list[k - 1], list[k]];
    const atrH = range14[h.index];
    if (!(atrH > 0) || r.index - l.index > MAX_HS_BARS || h.index - l.index < MIN_GAP || r.index - h.index < MIN_GAP) continue;
    const [pl, ph, pr] = [dir * l.price, dir * h.price, dir * r.price];
    if (ph - Math.max(pl, pr) < HEAD_ATR * atrH || Math.abs(pl - pr) > SHOULDER_ATR * atrH) continue;
    const t1 = valley(l.index, h.index);
    const t2 = valley(h.index, r.index);
    const neck = fitLine([
      { time: candles[t1.index].time, price: real(t1.p) },
      { time: candles[t2.index].time, price: real(t2.p) },
    ]);
    if (!neck) continue;
    if (ph - dir * priceAt(neck, h.time) < VALLEY_ATR * atrH) continue;
    const result = outcome(r.index + 1, (time) => priceAt(neck, time), ph, atrH);
    const end = result.index >= 0 ? candles[result.index].time : lastTime;
    const endPrice = priceAt(neck, end);
    const symmetry = Math.abs(pl - pr);
    out.push({
      id: `pattern:${top ? 'headShoulders' : 'inverseHeadShoulders'}:${l.time}`,
      model: 'pattern',
      kind: top ? 'headShoulders' : 'inverseHeadShoulders',
      direction: result.state === 'mitigated' ? (top ? 'bearish' : 'bullish') : top ? 'bearish' : 'bullish',
      startTime: l.time,
      endTime: end,
      levels: { neckline: priceAt(neck, r.time), head: h.price },
      evidence: [l.time, candles[t1.index].time, h.time, candles[t2.index].time, r.time, ...(result.state === 'mitigated' ? [end] : [])],
      reason: `Head at ${h.price} above shoulders at ${l.price} and ${r.price}; the neckline runs ${priceAt(neck, candles[t1.index].time).toFixed(4)} to ${endPrice.toFixed(4)}`
        + `${result.state === 'mitigated' ? `; a bar closed ${top ? 'below' : 'above'} it, so the pattern is confirmed` : result.state === 'invalidated' ? '; price closed beyond the head, so it failed' : '; no close through the neckline yet'}.`,
      ...confidence(result.state, symmetry, SHOULDER_ATR * atrH, 'shoulders'),
      state: result.state,
      lines: [{ from: { time: candles[t1.index].time, price: real(t1.p) }, to: { time: end, price: endPrice } }],
    });
  }
}

interface BuildArgs {
  kind: string; top: boolean; startTime: number; candles: Candle[]; lastTime: number;
  result: { state: FindingState; index: number }; neckline: number; extreme: number; evidence: number[];
  spread: number; limit: number; atrValue: number; lineFrom: { time: number }; flat: number; reason: string;
}

function build(a: BuildArgs): Finding {
  const end = a.result.index >= 0 ? a.candles[a.result.index].time : a.lastTime;
  const word = a.result.state === 'mitigated'
    ? `; a bar closed ${a.top ? 'below' : 'above'} the neckline, so the pattern is confirmed`
    : a.result.state === 'invalidated' ? `; price closed beyond the ${a.top ? 'top' : 'bottom'}, so it failed` : '; no close through the neckline yet';
  return {
    id: `pattern:${a.kind}:${a.startTime}`,
    model: 'pattern',
    kind: a.kind,
    direction: a.top ? 'bearish' : 'bullish',
    startTime: a.startTime,
    endTime: end,
    levels: { [a.top ? 'top' : 'bottom']: a.extreme, neckline: a.neckline },
    evidence: [...a.evidence, ...(a.result.state === 'mitigated' ? [end] : [])],
    reason: `${a.reason}${word}.`,
    ...confidence(a.result.state, a.spread, a.limit, 'peaks'),
    state: a.result.state,
    lines: [{ from: { time: a.startTime, price: a.flat }, to: { time: end, price: a.flat } }],
  };
}

function confidence(state: FindingState, spread: number, limit: number, what: string): { confidence: Confidence; confidenceWhy: string } {
  if (state === 'mitigated') return { confidence: 'high', confidenceWhy: 'A bar has closed through the neckline.' };
  if (spread < limit / 2) return { confidence: 'medium', confidenceWhy: `Not yet confirmed; the ${what} are within half the allowed distance.` };
  return { confidence: 'low', confidenceWhy: `Not yet confirmed; the ${what} are only just within the allowed distance.` };
}
