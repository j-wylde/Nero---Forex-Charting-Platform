import { fairValueGaps } from '@/lib/indicators/priceAction';
import { atr } from './swings';
import { LOOKBACK, sideOf, trackZone } from './zones';
import type { AnalysisInput, Direction, Finding, Settings } from './types';

/**
 * Fair value gaps from the existing detector, each followed through later bars: `tested`
 * when price re-enters, `mitigated` when a wick crosses the far edge, `invalidated` when a
 * bar closes through it. An invalidated gap also yields an inverse FVG of the opposite direction.
 */
export function gapFindings(input: AnalysisInput, _settings: Settings): Finding[] {
  const candles = input.candles.slice(-LOOKBACK);
  const index = new Map(candles.map((c, i) => [c.time, i]));
  const range14 = atr(candles, 14);
  const lastTime = candles.length ? candles[candles.length - 1].time : 0;
  const out: Finding[] = [];

  for (const box of fairValueGaps(candles, LOOKBACK, true)) {
    const m = index.get(box.fromTime);
    if (m === undefined || m < 1 || m + 1 >= candles.length) continue;
    const [first, middle, third] = [candles[m - 1], candles[m], candles[m + 1]];
    const direction: Direction = third.low > first.high ? 'bullish' : 'bearish';
    const side = sideOf(direction);
    const { top, bottom } = box;
    const track = trackZone(candles, m + 2, side, top, bottom, side === 'support' ? top : bottom);
    const big = (top - bottom) >= 0.5 * range14[m + 1];
    out.push({
      id: `smc:fvg:${middle.time}`,
      model: 'smc',
      kind: 'fvg',
      direction,
      startTime: middle.time,
      endTime: track.invalidatedAt === null ? lastTime : candles[track.invalidatedAt].time,
      levels: { top, bottom },
      evidence: [first.time, middle.time, third.time],
      reason: `Candles one and three of a ${direction} move left an unfilled gap between ${bottom} and ${top}.`,
      confidence: big ? 'medium' : 'low',
      confidenceWhy: big ? 'Gap is at least 0.5 x ATR(14) tall.' : 'Gap is under 0.5 x ATR(14) or ATR is not yet available.',
      state: track.state,
    });

    if (track.invalidatedAt !== null) {
      const flipped: Direction = direction === 'bullish' ? 'bearish' : 'bullish';
      const flipSide = sideOf(flipped);
      const at = candles[track.invalidatedAt];
      const after = trackZone(candles, track.invalidatedAt + 1, flipSide, top, bottom, flipSide === 'support' ? top : bottom);
      out.push({
        id: `smc:ifvg:${at.time}`,
        model: 'smc',
        kind: 'ifvg',
        direction: flipped,
        startTime: at.time,
        endTime: after.invalidatedAt === null ? lastTime : candles[after.invalidatedAt].time,
        levels: { top, bottom },
        evidence: [middle.time, at.time],
        reason: `A ${direction} gap was closed through, so the same zone may now act as ${flipped === 'bullish' ? 'support' : 'resistance'} (inverse FVG).`,
        confidence: 'low',
        confidenceWhy: 'Flipped zone; no retest has been required yet.',
        state: after.state,
      });
    }
  }
  return out;
}
