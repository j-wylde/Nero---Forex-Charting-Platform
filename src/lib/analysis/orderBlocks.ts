import { LOOKBACK, sideOf, trackZone } from './zones';
import type { AnalysisInput, Direction, Finding, Settings } from './types';

/**
 * Order blocks: the last opposite-colour candle in the leg that produced a BOS or MSS. The
 * block is `tested` once price reaches its midpoint and `invalidated` on a close through its
 * far side; an invalidated block becomes a breaker block of the opposite direction.
 */
export function orderBlockFindings(input: AnalysisInput, _settings: Settings, structure: Finding[]): Finding[] {
  const { candles } = input;
  if (candles.length === 0) return [];
  const index = new Map(candles.map((c, i) => [c.time, i]));
  const oldest = candles[Math.max(0, candles.length - LOOKBACK)].time;
  const lastTime = candles[candles.length - 1].time;
  const seen = new Set<string>();
  const out: Finding[] = [];

  for (const brk of structure) {
    if ((brk.kind !== 'bos' && brk.kind !== 'mss') || brk.endTime < oldest) continue;
    const swing = index.get(brk.startTime);
    const end = index.get(brk.endTime);
    if (swing === undefined || end === undefined) continue;
    let found = -1;
    for (let k = end - 1; k > swing; k -= 1) {
      const c = candles[k];
      if (brk.direction === 'bullish' ? c.close < c.open : c.close > c.open) {
        found = k;
        break;
      }
    }
    const key = `${found}:${brk.direction}`;
    if (found < 0 || seen.has(key)) continue;
    seen.add(key);

    const block = candles[found];
    const { high: top, low: bottom } = block;
    const middle = (top + bottom) / 2;
    const direction = brk.direction;
    const side = sideOf(direction);
    const track = trackZone(candles, end + 1, side, top, bottom, middle);
    out.push({
      id: `smc:orderBlock:${block.time}`,
      model: 'smc',
      kind: 'orderBlock',
      direction,
      startTime: block.time,
      endTime: track.invalidatedAt === null ? lastTime : candles[track.invalidatedAt].time,
      levels: { top, bottom },
      evidence: [block.time, brk.endTime],
      reason: `The last ${direction === 'bullish' ? 'red' : 'green'} candle before the ${direction} ${brk.kind.toUpperCase()} that closed beyond ${brk.levels.broken}.`,
      confidence: brk.kind === 'mss' ? 'high' : 'medium',
      confidenceWhy: brk.kind === 'mss' ? 'Block behind a market-structure shift with displacement.' : 'Block behind a break of structure; no displacement test.',
      state: track.state,
    });

    if (track.invalidatedAt !== null) {
      const flipped: Direction = direction === 'bullish' ? 'bearish' : 'bullish';
      const flipSide = sideOf(flipped);
      const at = candles[track.invalidatedAt];
      const after = trackZone(candles, track.invalidatedAt + 1, flipSide, top, bottom, flipSide === 'support' ? top : bottom);
      out.push({
        id: `smc:breakerBlock:${at.time}`,
        model: 'smc',
        kind: 'breakerBlock',
        direction: flipped,
        startTime: at.time,
        endTime: after.invalidatedAt === null ? lastTime : candles[after.invalidatedAt].time,
        levels: { top, bottom },
        evidence: [block.time, at.time],
        reason: `A ${direction} order block was closed through, so the same zone may now act as ${flipped === 'bullish' ? 'support' : 'resistance'}.`,
        confidence: 'low',
        confidenceWhy: 'Flipped zone; no retest has been required yet.',
        state: after.state,
      });
    }
  }
  return out;
}
