import { atr, swingPoints, type Swing } from './swings';
import type { AnalysisInput, Direction, Finding, Settings } from './types';

/** A CHoCH whose breaking bar is at least this many ATRs tall is reported as an MSS. */
const DISPLACEMENT_ATR = 1.5;

interface Scan {
  findings: Finding[];
  trend: Direction;
}

/**
 * Walks the bars once. At each bar only swings that have already been confirmed (strength
 * bars after them) count, so a later bar never changes an earlier finding. A break is a bar
 * CLOSE beyond the last unbroken swing; a wick does not count. The first break sets the
 * trend (as a BOS); a break with the trend is a BOS, a break against it a CHoCH, or an MSS
 * when the breaking bar is a displacement candle.
 */
function scan(input: AnalysisInput, settings: Settings): Scan {
  const { candles } = input;
  const strength = settings.swingStrength;
  const swings = swingPoints(candles, strength);
  const range = atr(candles, 14);
  const findings: Finding[] = [];
  let trend: Direction = 'neutral';
  let high: (Swing & { broken: boolean }) | null = null;
  let low: (Swing & { broken: boolean }) | null = null;
  let next = 0;

  for (let i = 0; i < candles.length; i += 1) {
    while (next < swings.length && swings[next].index + strength <= i) {
      const swing = swings[next];
      if (swing.type === 'high') high = { ...swing, broken: false };
      else low = { ...swing, broken: false };
      next += 1;
    }
    const bar = candles[i];
    let broken: Swing | null = null;
    let direction: Direction = 'neutral';
    if (high && !high.broken && bar.close > high.price) {
      high.broken = true;
      broken = high;
      direction = 'bullish';
    } else if (low && !low.broken && bar.close < low.price) {
      low.broken = true;
      broken = low;
      direction = 'bearish';
    }
    if (!broken) continue;

    const against = trend !== 'neutral' && trend !== direction;
    const displaced = against && range[i] > 0 && bar.high - bar.low >= DISPLACEMENT_ATR * range[i];
    const kind = !against ? 'bos' : displaced ? 'mss' : 'choch';
    const side = direction === 'bullish' ? 'above' : 'below';
    findings.push({
      id: `structure:${kind}:${broken.time}`,
      model: 'structure',
      kind,
      direction,
      startTime: broken.time,
      endTime: bar.time,
      levels: { broken: broken.price },
      evidence: [broken.time, bar.time],
      reason:
        kind === 'bos'
          ? `A bar closed ${side} the swing ${broken.type} at ${broken.price}, continuing the ${direction} move.`
          : `A bar closed ${side} the swing ${broken.type} at ${broken.price}, against the previous ${trend} structure${displaced ? ' with a displacement candle' : ''}.`,
      confidence: kind === 'mss' ? 'high' : 'medium',
      confidenceWhy:
        kind === 'mss'
          ? `Breaking bar range was at least ${DISPLACEMENT_ATR} x ATR(14).`
          : 'Close beyond a confirmed swing; no displacement test applied.',
      state: 'fresh',
    });
    trend = direction;
  }
  return { findings, trend };
}

/** BOS, CHoCH and MSS findings in time order. */
export function structureFindings(input: AnalysisInput, settings: Settings): Finding[] {
  return scan(input, settings).findings;
}

/** Direction of the latest structure break; neutral until one has happened. */
export function trendAt(input: AnalysisInput, settings: Settings): Direction {
  return scan(input, settings).trend;
}
