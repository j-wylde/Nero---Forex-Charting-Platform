import { atr, swingPoints, type Swing } from '../swings';
import { LOOKBACK } from '../zones';
import type { AnalysisInput, Confidence, Direction, Finding, PatternLine, Settings } from '../types';
import { firstCloseBeyond, fitLine, priceAt, slopePerBar } from './geometry';

const MIN_BARS = 30;
const MIN_SPAN = 15;
const MAX_SPAN = 150;
/** Every swing must sit within this many ATRs of its fitted line. */
const TOUCH_ATR = 0.35;
/** Slopes are in ATR per bar: under this is flat. */
const FLAT = 0.03;
/** Converging: the gap at the end is under this share of the gap at the start. */
const CONVERGING = 0.8;
/** Parallel: the two slopes differ by under this. */
const PARALLEL = 0.02;
/** A range or channel must be at least this many ATRs tall. */
const MIN_GAP_ATR = 2;
/** An unbroken pattern whose last touch is older than this many bars is stale. */
const STALE_BARS = 40;

/** Triangles, wedges, channels and ranges: trendlines through the last swing highs and lows. */
export function consolidationFindings(input: AnalysisInput, settings: Settings): Finding[] {
  const { candles, timeframeSeconds } = input;
  if (candles.length < MIN_BARS) return [];
  const range14 = atr(candles, 14);
  const oldest = candles.length - LOOKBACK;
  const swings = swingPoints(candles, settings.swingStrength)
    .filter((s) => s.index >= oldest)
    .sort((a, b) => a.index - b.index);
  const lastIndex = candles.length - 1;
  const out: Finding[] = [];
  let acceptedStart = Number.POSITIVE_INFINITY;

  for (let pos = swings.length - 1; pos >= 0; pos -= 1) {
    const e = swings[pos];
    if (e.index >= acceptedStart) continue;
    const atrE = range14[e.index];
    if (!(atrE > 0)) continue;
    for (const n of [3, 2]) {
      const slice = swings.slice(pos - 2 * n + 1, pos + 1);
      const found = slice.length === 2 * n ? candidate(slice, n, e, atrE) : null;
      if (found) {
        out.push(found.finding);
        acceptedStart = slice[0].index;
        break;
      }
    }
  }
  return out.sort((a, b) => b.startTime - a.startTime);

  function candidate(slice: Swing[], n: number, e: Swing, atrE: number): { finding: Finding } | null {
    for (let i = 1; i < slice.length; i += 1) if (slice[i].type === slice[i - 1].type) return null;
    const span = e.index - slice[0].index;
    if (span < MIN_SPAN || span > MAX_SPAN) return null;
    const highs = slice.filter((s) => s.type === 'high');
    const lows = slice.filter((s) => s.type === 'low');
    const upper = fitLine(highs.map((s) => ({ time: s.time, price: s.price })));
    const lower = fitLine(lows.map((s) => ({ time: s.time, price: s.price })));
    if (!upper || !lower) return null;
    for (const s of highs) if (!(Math.abs(s.price - priceAt(upper, s.time)) <= TOUCH_ATR * atrE)) return null;
    for (const s of lows) if (!(Math.abs(s.price - priceAt(lower, s.time)) <= TOUCH_ATR * atrE)) return null;
    const t0 = slice[0].time;
    const gapStart = priceAt(upper, t0) - priceAt(lower, t0);
    const gapEnd = priceAt(upper, e.time) - priceAt(lower, e.time);
    if (!(gapStart > 0) || !(gapEnd > 0)) return null;
    const su = slopePerBar(upper, timeframeSeconds) / atrE;
    const sl = slopePerBar(lower, timeframeSeconds) / atrE;
    if (!Number.isFinite(su) || !Number.isFinite(sl)) return null;
    const kind = classify(su, sl, gapStart, gapEnd, atrE);
    if (!kind) return null;

    const broke = Math.min(
      ...[
        firstCloseBeyond(candles, e.index + 1, 'above', (t) => priceAt(upper, t)),
        firstCloseBeyond(candles, e.index + 1, 'below', (t) => priceAt(lower, t)),
      ].filter((i) => i >= 0),
      Number.POSITIVE_INFINITY,
    );
    const broken = Number.isFinite(broke);
    if (!broken && lastIndex - e.index > STALE_BARS) return null;
    // No stacking: this pattern's whole life (through its breakout, or to the newest bar) must end before the newer one starts.
    if ((broken ? broke : lastIndex) >= acceptedStart) return null;
    const end = broken ? candles[broke].time : candles[lastIndex].time;
    let direction: Direction = kind.direction;
    let edge = '';
    if (broken) {
      const above = candles[broke].close > priceAt(upper, candles[broke].time);
      direction = above ? 'bullish' : 'bearish';
      edge = `; a bar closed ${above ? 'above the upper' : 'below the lower'} line, so the pattern is confirmed`;
    } else edge = '; no close through either line yet';

    const line = (l: PatternLine): PatternLine => ({
      from: { time: t0, price: priceAt(l, t0) },
      to: { time: end, price: priceAt(l, end) },
    });
    return {
      finding: {
        id: `pattern:${kind.name}:${t0}`,
        model: 'pattern',
        kind: kind.name,
        direction,
        startTime: t0,
        endTime: end,
        levels: { upper: priceAt(upper, end), lower: priceAt(lower, end) },
        evidence: [...slice.map((s) => s.time), ...(broken ? [end] : [])],
        reason: `${n} swing highs and ${n} swing lows over ${span} bars fit two lines within ${TOUCH_ATR} x ATR; slopes ${su.toFixed(3)} and ${sl.toFixed(3)} ATR per bar, gap ${gapStart.toFixed(4)} narrowing to ${gapEnd.toFixed(4)}${edge}.`,
        ...confidence(n, broken),
        state: broken ? 'mitigated' : 'fresh',
        lines: [line(upper), line(lower)],
      },
    };
  }
}

function classify(su: number, sl: number, gapStart: number, gapEnd: number, atrValue: number): { name: string; direction: Direction } | null {
  const flatU = Math.abs(su) < FLAT;
  const flatL = Math.abs(sl) < FLAT;
  const converging = gapEnd < CONVERGING * gapStart;
  const tall = gapEnd >= MIN_GAP_ATR * atrValue;
  if (flatU && flatL) return tall ? { name: 'range', direction: 'neutral' } : null;
  if (flatU && sl >= FLAT && converging) return { name: 'ascendingTriangle', direction: 'bullish' };
  if (flatL && su <= -FLAT && converging) return { name: 'descendingTriangle', direction: 'bearish' };
  if (su <= -FLAT && sl >= FLAT) return { name: 'symmetricalTriangle', direction: 'neutral' };
  if (su >= FLAT && sl >= FLAT && converging) return { name: 'risingWedge', direction: 'bearish' };
  if (su <= -FLAT && sl <= -FLAT && converging) return { name: 'fallingWedge', direction: 'bullish' };
  if (Math.abs(su - sl) < PARALLEL && !flatU && !flatL && tall) {
    return su > 0 ? { name: 'channelUp', direction: 'bullish' } : { name: 'channelDown', direction: 'bearish' };
  }
  return null;
}

function confidence(touches: number, broken: boolean): { confidence: Confidence; confidenceWhy: string } {
  if (touches === 3 && broken) return { confidence: 'high', confidenceWhy: 'Three touches on each line and a bar has closed through one of them.' };
  if (touches === 3) return { confidence: 'medium', confidenceWhy: 'Three touches on each line, not yet broken.' };
  return { confidence: 'low', confidenceWhy: 'Only two touches on each line.' };
}
