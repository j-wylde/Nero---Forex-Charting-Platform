import type { Candle } from '@/lib/market/types';
import { atr } from './swings';
import type { AnalysisInput, Direction, Finding, Settings } from './types';

/** Only the newest bars are scanned. */
const SCAN_BARS = 200;

const body = (c: Candle) => Math.abs(c.close - c.open);
const range = (c: Candle) => c.high - c.low;
const bullish = (c: Candle) => c.close > c.open;
const bearish = (c: Candle) => c.close < c.open;
const mid = (c: Candle) => (c.open + c.close) / 2;
const bodyTop = (c: Candle) => Math.max(c.open, c.close);
const bodyBottom = (c: Candle) => Math.min(c.open, c.close);
/** A bar with a real range whose body is at least half of it. */
const strong = (c: Candle) => range(c) > 0 && body(c) >= 0.5 * range(c);
const small = (c: Candle) => range(c) > 0 && body(c) <= 0.3 * range(c);

function finding(kind: string, direction: Direction, bars: Candle[], reason: string, confidence: 'low' | 'medium', why: string): Finding {
  const first = bars[0];
  const last = bars[bars.length - 1];
  return {
    id: `candle:${kind}:${first.time}`,
    model: 'candle',
    kind,
    direction,
    startTime: first.time,
    endTime: last.time,
    levels: { high: Math.max(...bars.map((b) => b.high)), low: Math.min(...bars.map((b) => b.low)) },
    evidence: bars.map((b) => b.time),
    reason,
    confidence,
    confidenceWhy: why,
    state: 'fresh',
  };
}

const ONE = 'Single-bar pattern with no context test.';
const FEW = 'Multi-bar pattern; body and range ratios checked, no trend context.';

/** Candle patterns that end on each of the newest bars. Zero-range bars never form one. */
export function candleFindings(input: AnalysisInput, _settings: Settings): Finding[] {
  const { candles } = input;
  const range14 = atr(candles, 14);
  const out: Finding[] = [];
  for (let i = Math.max(0, candles.length - SCAN_BARS); i < candles.length; i += 1) {
    const c = candles[i];
    const p = i >= 1 ? candles[i - 1] : null;
    const pp = i >= 2 ? candles[i - 2] : null;

    if (range(c) > 0) {
      if (body(c) <= 0.1 * range(c)) {
        out.push(finding('doji', 'neutral', [c], 'Open and close are within 10% of the bar range: indecision.', 'low', ONE));
      }
      const upper = c.high - bodyTop(c);
      const lower = bodyBottom(c) - c.low;
      const wick = Math.max(upper, lower);
      if (wick >= 2 * body(c) && wick >= 0.6 * range(c) && upper !== lower) {
        const dir: Direction = lower > upper ? 'bullish' : 'bearish';
        out.push(finding('pinbar', dir, [c], `A ${lower > upper ? 'lower' : 'upper'} wick of at least 60% of the range rejected price.`, 'low', ONE));
      }
    }

    if (p && range(c) > 0 && range(p) > 0) {
      if (body(c) > 0 && body(p) > 0 && bullish(c) !== bullish(p) && bodyTop(c) >= bodyTop(p) && bodyBottom(c) <= bodyBottom(p) && (bodyTop(c) > bodyTop(p) || bodyBottom(c) < bodyBottom(p))) {
        out.push(finding('engulfing', bullish(c) ? 'bullish' : 'bearish', [p, c], 'The body covers the previous opposite-colour body.', 'medium', FEW));
      }
      if (c.high < p.high && c.low > p.low) {
        out.push(finding('insidebar', 'neutral', [p, c], 'The bar trades inside the previous bar: compression.', 'low', FEW));
      }
      if (c.high > p.high && c.low < p.low) {
        out.push(finding('outsidebar', bullish(c) ? 'bullish' : bearish(c) ? 'bearish' : 'neutral', [p, c], 'The bar takes out both the previous high and low.', 'low', FEW));
      }
      const tolerance = 0.05 * range14[i];
      if (tolerance > 0) {
        if (bullish(p) && bearish(c) && Math.abs(c.high - p.high) <= tolerance) {
          out.push(finding('tweezertop', 'bearish', [p, c], 'Two bars share a high within 0.05 x ATR, green then red.', 'low', FEW));
        }
        if (bearish(p) && bullish(c) && Math.abs(c.low - p.low) <= tolerance) {
          out.push(finding('tweezerbottom', 'bullish', [p, c], 'Two bars share a low within 0.05 x ATR, red then green.', 'low', FEW));
        }
      }
    }

    if (p && pp) {
      if (bearish(pp) && strong(pp) && small(p) && bullish(c) && strong(c) && c.close > mid(pp)) {
        out.push(finding('morningstar', 'bullish', [pp, p, c], 'A strong red bar, a small bar, then a strong green bar closing above the first body midpoint.', 'medium', FEW));
      }
      if (bullish(pp) && strong(pp) && small(p) && bearish(c) && strong(c) && c.close < mid(pp)) {
        out.push(finding('eveningstar', 'bearish', [pp, p, c], 'A strong green bar, a small bar, then a strong red bar closing below the first body midpoint.', 'medium', FEW));
      }
      const rising = [pp, p, c].every((b) => bullish(b) && strong(b)) && p.close > pp.close && c.close > p.close
        && p.open >= bodyBottom(pp) && p.open <= bodyTop(pp) && c.open >= bodyBottom(p) && c.open <= bodyTop(p);
      if (rising) out.push(finding('threesoldiers', 'bullish', [pp, p, c], 'Three strong green bars closing higher, each opening inside the last body.', 'medium', FEW));
      const falling = [pp, p, c].every((b) => bearish(b) && strong(b)) && p.close < pp.close && c.close < p.close
        && p.open >= bodyBottom(pp) && p.open <= bodyTop(pp) && c.open >= bodyBottom(p) && c.open <= bodyTop(p);
      if (falling) out.push(finding('threecrows', 'bearish', [pp, p, c], 'Three strong red bars closing lower, each opening inside the last body.', 'medium', FEW));
    }
  }
  return out;
}
