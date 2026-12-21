import { describe, expect, it } from 'vitest';
import { levelFindings } from '@/lib/analysis/levels';
import { liquidityFindings } from '@/lib/analysis/liquidity';
import { DEFAULT_SETTINGS, type AnalysisInput } from '@/lib/analysis/types';
import { series } from './fixtures/analysis';

type Bar = [number, number, number, number];
const settings = { ...DEFAULT_SETTINGS, swingStrength: 1 };
const H = 3600;
const input = (bars: Bar[], forexDay = false, start = 0): AnalysisInput => ({ candles: series(bars, start), timeframeSeconds: H, forexDay });
/** Reflects prices about 10 so a high-side fixture becomes its low-side twin. */
const mirror = (bars: Bar[]): Bar[] => bars.map(([o, h, l, c]) => [20 - o, 20 - l, 20 - h, 20 - c]);

/** Fifteen bars of range 1 so ATR(14) exists, then two swing highs at 12 and 12.02. */
const FILL: Bar[] = Array.from({ length: 15 }, () => [10, 10.5, 9.5, 10]);
const TWIN: Bar[] = [[10, 12, 10, 11], [11, 11.5, 10, 10.5], [10.5, 11, 10, 10.8], [10.8, 12.02, 10.5, 11.5], [11.5, 11.8, 10.8, 11]];

describe('liquidityFindings', () => {
  const of = (bars: Bar[], kind: string) => liquidityFindings(input(bars), settings).filter((f) => f.kind === kind);

  it('two swing highs within 0.1 ATR make equalHighs at the higher price', () => {
    const found = of([...FILL, ...TWIN], 'equalHighs');
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ model: 'smc', levels: { level: 12.02 }, startTime: 15 * H, endTime: 19 * H, state: 'fresh' });
    expect(found[0].evidence).toEqual([15 * H, 18 * H]);
  });

  it('swing highs further apart than 0.1 ATR are not equal', () => {
    const wide = [...FILL, ...TWIN.slice(0, 3), [10.8, 12.6, 10.5, 11.5] as Bar, TWIN[4]];
    expect(of(wide, 'equalHighs')).toEqual([]);
  });

  it('a wick above the level that closes back below is a bearish sweep', () => {
    const bars: Bar[] = [...FILL, ...TWIN, [11, 12.3, 10.9, 11.4]];
    const sweeps = of(bars, 'sweep');
    expect(sweeps).toHaveLength(1);
    expect(sweeps[0]).toMatchObject({ direction: 'bearish', startTime: 20 * H, levels: { level: 12.02 } });
    expect(of(bars, 'equalHighs')[0].state).toBe('mitigated');
  });

  it('a close above the level is not a sweep', () => {
    const bars: Bar[] = [...FILL, ...TWIN, [11, 12.5, 10.9, 12.3]];
    expect(of(bars, 'sweep')).toEqual([]);
    expect(of(bars, 'equalHighs')[0].state).toBe('invalidated');
  });

  it('equal lows mirror equal highs, and a wick below that closes back above is a bullish sweep', () => {
    const bars = mirror([...FILL, ...TWIN, [11, 12.3, 10.9, 11.4]]);
    expect(of(bars, 'equalLows')[0]).toMatchObject({ levels: { level: 20 - 12.02 } });
    expect(of(bars, 'sweep')[0]).toMatchObject({ direction: 'bullish' });
  });

  it('gives nothing when there are no swings', () => {
    expect(liquidityFindings(input(Array.from({ length: 20 }, () => [5, 5, 5, 5] as Bar)), settings)).toEqual([]);
  });
});

describe('levelFindings', () => {
  const RANGE: Bar[] = [[11, 12, 10.5, 11.5], [11.5, 14, 11, 13], [13, 13.5, 11.5, 12], [12, 12.5, 10, 10.5], [10.5, 11.5, 10.4, 11]];
  const pd = (bars: Bar[]) => levelFindings(input(bars), settings).filter((f) => f.kind === 'premiumDiscount');

  it('a last close below the midpoint of the swing range is discount', () => {
    const found = pd(RANGE);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ direction: 'bullish', levels: { high: 14, low: 10, equilibrium: 12 }, startTime: H, endTime: 4 * H });
    expect(found[0].reason).toContain('discount');
  });

  it('a last close above the midpoint is premium', () => {
    const found = pd(mirror(RANGE));
    expect(found[0]).toMatchObject({ direction: 'bearish' });
    expect(found[0].reason).toContain('premium');
  });

  const DAY0 = Date.UTC(2026, 0, 12) / 1000;
  /** Hourly bars from 12 Jan 00:00 UTC to 14 Jan 10:00 UTC; a spike to 20 at 13 Jan 23:00 UTC. */
  const DAYS: Bar[] = Array.from({ length: 59 }, (_, i) => (i === 47 ? [10.5, 20, 10, 11] : [10.5, 11, 10, 10.5]) as Bar);
  const day = (forexDay: boolean) => levelFindings(input(DAYS, forexDay, DAY0), settings);

  it('previous day high comes from the prior forex day when forexDay is true', () => {
    expect(day(true).find((f) => f.kind === 'pdh')).toMatchObject({ levels: { level: 11 } });
    expect(day(true).find((f) => f.kind === 'pdl')).toMatchObject({ levels: { level: 10 } });
  });

  it('previous day high comes from the prior UTC day when forexDay is false', () => {
    expect(day(false).find((f) => f.kind === 'pdh')).toMatchObject({ levels: { level: 20 }, direction: 'neutral' });
  });

  it('gives no premium or discount and no levels for an input with no swings or periods', () => {
    expect(levelFindings(input(Array.from({ length: 20 }, () => [5, 5, 5, 5] as Bar)), settings)).toEqual([]);
  });
});
