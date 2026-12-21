import { describe, expect, it } from 'vitest';
import { gapFindings } from '@/lib/analysis/gaps';
import { orderBlockFindings } from '@/lib/analysis/orderBlocks';
import { structureFindings } from '@/lib/analysis/structure';
import { DEFAULT_SETTINGS, type AnalysisInput } from '@/lib/analysis/types';
import { zoneFindings } from '@/lib/analysis/zones';
import { series } from './fixtures/analysis';

type Bar = [number, number, number, number];
const settings = { ...DEFAULT_SETTINGS, swingStrength: 1 };
const input = (bars: Bar[]): AnalysisInput => ({ candles: series(bars), timeframeSeconds: 3600, forexDay: false });
const H = 3600;

/** Seventeen bars of range 1 (so ATR is about 1), then a quiet two-bar base at 9.9 to 10.25. */
const FILL: Bar[] = Array.from({ length: 17 }, () => [10, 10.5, 9.5, 10]);
const BASE: Bar[] = [[10, 10.2, 9.9, 10.1], [10.1, 10.25, 9.95, 10.05]];
const UP: Bar = [10.1, 13, 10.05, 12.8];
const DOWN: Bar = [9.9, 9.95, 7, 7.2];

describe('zoneFindings (supply and demand)', () => {
  it('a demand zone needs a quiet base then a 1.5 ATR impulse', () => {
    const found = zoneFindings(input([...FILL, ...BASE, UP, [12.8, 13.2, 12.5, 13]]), settings);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ model: 'sd', kind: 'demand', direction: 'bullish', state: 'fresh', startTime: 17 * H, levels: { top: 10.25, bottom: 9.9 } });
  });

  it('an impulse with no quiet base before it makes no zone', () => {
    expect(zoneFindings(input([...FILL, [10, 10.5, 9.5, 10], [10, 10.6, 9.4, 10.1], UP]), settings)).toEqual([]);
  });

  it('a bearish impulse out of a quiet base is a supply zone', () => {
    const found = zoneFindings(input([...FILL, ...BASE, DOWN, [7.2, 7.4, 6.8, 7]]), settings);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ kind: 'supply', direction: 'bearish', state: 'fresh', levels: { top: 10.25, bottom: 9.9 } });
  });

  it('a zone price has re-entered, but held, is tested', () => {
    const found = zoneFindings(input([...FILL, ...BASE, UP, [12.8, 12.9, 10.2, 10.6]]), settings);
    expect(found[0].state).toBe('tested');
  });

  it('a demand zone that price closes below becomes invalidated', () => {
    const found = zoneFindings(input([...FILL, ...BASE, UP, [12.8, 12.9, 9.5, 9.8]]), settings);
    expect(found[0]).toMatchObject({ state: 'invalidated', endTime: 20 * H });
  });

  it('is skipped when there are fewer than 20 bars', () => {
    expect(zoneFindings(input([...FILL.slice(0, 10), ...BASE, UP]), settings)).toEqual([]);
  });
});

describe('orderBlockFindings', () => {
  const RISE: Bar[] = [[10, 11, 9, 10], [10, 13, 10, 12], [12, 12, 10, 11], [11, 12.5, 10.5, 12], [12, 14, 12.2, 13.8]];
  const blocks = (bars: Bar[]) => {
    const i = input(bars);
    return orderBlockFindings(i, settings, structureFindings(i, settings));
  };

  it('the order block is the last red candle before the bullish BOS displacement', () => {
    const found = blocks(RISE);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ model: 'smc', kind: 'orderBlock', direction: 'bullish', state: 'fresh', startTime: 2 * H, levels: { top: 12, bottom: 10 } });
    expect(found[0].evidence).toEqual([2 * H, 4 * H]);
  });

  it('is not made when the leg has no opposite-colour candle', () => {
    expect(blocks([RISE[0], RISE[1], [11, 12, 10, 11.5], RISE[3], RISE[4]])).toEqual([]);
  });

  it('is tested once price reaches its midpoint', () => {
    expect(blocks([...RISE, [13.8, 13.9, 10.9, 13.5]])[0].state).toBe('tested');
  });

  it('an order block closed through is reported as a breaker block of the opposite direction', () => {
    const found = blocks([...RISE, [13.8, 13.9, 9.5, 9.6]]);
    expect(found.find((f) => f.kind === 'orderBlock')).toMatchObject({ state: 'invalidated', endTime: 5 * H });
    expect(found.find((f) => f.kind === 'breakerBlock')).toMatchObject({ direction: 'bearish', state: 'fresh', startTime: 5 * H, levels: { top: 12, bottom: 10 } });
  });
});

describe('gapFindings', () => {
  const GAP: Bar[] = [[10, 10.5, 9.8, 10.4], [10.4, 12, 10.3, 11.8], [11.8, 12.5, 11, 12.2]];
  const gaps = (bars: Bar[]) => gapFindings(input(bars), settings);

  it('a three-candle gap is an fvg with its top and bottom', () => {
    const found = gaps([...GAP, [12.2, 12.6, 11.8, 12.4]]);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ model: 'smc', kind: 'fvg', direction: 'bullish', state: 'fresh', startTime: H, levels: { top: 11, bottom: 10.5 } });
    expect(found[0].evidence).toEqual([0, H, 2 * H]);
  });

  it('price that enters the gap but does not close through leaves no ifvg', () => {
    const found = gaps([...GAP, [12.2, 12.3, 10.9, 12.1]]);
    expect(found.map((f) => f.kind)).toEqual(['fvg']);
    expect(found[0].state).toBe('tested');
  });

  it('a close through an fvg produces an ifvg of the opposite direction', () => {
    const found = gaps([...GAP, [12.2, 12.3, 10.2, 10.3]]);
    expect(found.find((f) => f.kind === 'fvg')?.state).toBe('invalidated');
    expect(found.find((f) => f.kind === 'ifvg')).toMatchObject({ direction: 'bearish', startTime: 3 * H, levels: { top: 11, bottom: 10.5 } });
  });
});
