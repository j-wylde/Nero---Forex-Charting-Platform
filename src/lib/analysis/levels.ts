import { periodLevels, type Period } from '@/lib/indicators/priceAction';
import { swingPoints } from './swings';
import type { AnalysisInput, Direction, Finding, Settings } from './types';

const PERIODS: Array<{ period: Period; high: string; low: string; name: string }> = [
  { period: 'day', high: 'pdh', low: 'pdl', name: 'day' },
  { period: 'week', high: 'pwh', low: 'pwl', name: 'week' },
  { period: 'month', high: 'pmh', low: 'pml', name: 'month' },
];

/**
 * Where the last close sits in the last swing range (premium above its midpoint, discount
 * below), plus the previous day, week and month highs and lows. Only completed periods feed
 * the levels, and the first loaded period is never reported because it may be partial.
 */
export function levelFindings(input: AnalysisInput, settings: Settings): Finding[] {
  const { candles, forexDay } = input;
  if (candles.length === 0) return [];
  const out: Finding[] = [];
  const last = candles[candles.length - 1];

  const swings = swingPoints(candles, settings.swingStrength);
  const high = [...swings].reverse().find((s) => s.type === 'high');
  const low = [...swings].reverse().find((s) => s.type === 'low');
  if (high && low && high.price > low.price) {
    const equilibrium = (high.price + low.price) / 2;
    const premium = last.close > equilibrium;
    const discount = last.close < equilibrium;
    const direction: Direction = premium ? 'bearish' : discount ? 'bullish' : 'neutral';
    const zone = premium ? 'premium' : discount ? 'discount' : 'equilibrium';
    out.push({
      id: `smc:premiumDiscount:${Math.min(high.time, low.time)}`,
      model: 'smc',
      kind: 'premiumDiscount',
      direction,
      startTime: Math.min(high.time, low.time),
      endTime: last.time,
      levels: { high: high.price, low: low.price, equilibrium, close: last.close },
      evidence: [high.time, low.time],
      reason: `The last close (${last.close}) is in ${zone === 'equilibrium' ? 'equilibrium' : `the ${zone} half`} of the swing range ${low.price} to ${high.price} (midpoint ${equilibrium}).`,
      confidence: 'low',
      confidenceWhy: 'Position inside the most recent swing range only.',
      state: 'fresh',
    });
  }

  for (const { period, high: highKind, low: lowKind, name } of PERIODS) {
    const levels = periodLevels(candles, period, forexDay);
    const n = candles.length - 1;
    for (const [kind, series, isHigh] of [[highKind, levels.high, true], [lowKind, levels.low, false]] as const) {
      const level = series[n];
      if (!Number.isFinite(level)) continue;
      let from = n;
      while (from > 0 && series[from - 1] === level) from -= 1;
      const taken = candles.slice(from).some((c) => (isHigh ? c.high > level : c.low < level));
      out.push({
        id: `smc:${kind}:${candles[from].time}`,
        model: 'smc',
        kind,
        direction: 'neutral',
        startTime: candles[from].time,
        endTime: last.time,
        levels: { level },
        evidence: [candles[from].time],
        reason: `Previous ${name} ${isHigh ? 'high' : 'low'} at ${level}.`,
        confidence: 'high',
        confidenceWhy: 'Objective level from a completed period.',
        state: taken ? 'mitigated' : 'fresh',
      });
    }
  }
  return out;
}
