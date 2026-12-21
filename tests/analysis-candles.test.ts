import { describe, expect, it } from 'vitest';
import { candleFindings } from '@/lib/analysis/candles';
import { DEFAULT_SETTINGS } from '@/lib/analysis/types';
import { series } from './fixtures/analysis';

type Bar = [number, number, number, number];
const run = (bars: Bar[]) => candleFindings({ candles: series(bars), timeframeSeconds: 3600, forexDay: false }, DEFAULT_SETTINGS);
const of = (bars: Bar[], kind: string) => run(bars).filter((f) => f.kind === kind);
/** Fifteen quiet bars so ATR(14) exists. */
const QUIET: Bar[] = Array.from({ length: 15 }, (_, k) => [10 + k * 0.01, 10.5 + k * 0.01, 9.5 + k * 0.01, 10 + k * 0.01]);

describe('candleFindings', () => {
  it('bullish engulfing: the body covers the previous red body', () => {
    const found = of([[10, 10.2, 9, 9.2], [9, 10.6, 8.9, 10.4]], 'engulfing');
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ model: 'candle', direction: 'bullish', startTime: 0, endTime: 3600, state: 'fresh' });
    expect(found[0].evidence).toEqual([0, 3600]);
  });

  it('a body that does not cover the previous body is not engulfing', () => {
    expect(of([[10, 10.2, 9, 9.2], [9.4, 10, 9.3, 9.9]], 'engulfing')).toEqual([]);
  });

  it('pin bar with a long lower wick is bullish', () => {
    const found = of([[10, 10.2, 7, 10.1]], 'pinbar');
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ direction: 'bullish', levels: { high: 10.2, low: 7 } });
  });

  it('pin bar with a long upper wick is bearish', () => {
    expect(of([[10, 13, 9.9, 9.95]], 'pinbar')[0]).toMatchObject({ direction: 'bearish' });
  });

  it('doji needs a body of at most 10% of the range', () => {
    expect(of([[10, 11, 9, 10.1]], 'doji')).toHaveLength(1);
    expect(of([[10, 11, 9, 10.3]], 'doji')).toHaveLength(0);
  });

  it('inside bar sits within the previous high and low', () => {
    expect(of([[10, 12, 8, 11], [10.5, 11, 9, 10.6]], 'insidebar')).toHaveLength(1);
  });

  it('outside bar takes out both the previous high and low', () => {
    expect(of([[10, 11, 9, 10.5], [10, 12, 8, 11.5]], 'outsidebar')[0]).toMatchObject({ direction: 'bullish' });
  });

  it('morning star: red bar, small middle bar, green bar closing above the first body midpoint', () => {
    const found = of([[12, 12.2, 9.8, 10], [9.6, 9.9, 9.3, 9.7], [10, 12.2, 9.9, 12]], 'morningstar');
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ direction: 'bullish', startTime: 0, endTime: 7200 });
  });

  it('evening star mirrors the morning star', () => {
    expect(of([[10, 12.2, 9.8, 12], [12.4, 12.7, 12.1, 12.3], [12, 12.1, 9.8, 10]], 'eveningstar')[0]).toMatchObject({ direction: 'bearish' });
  });

  it('three white soldiers: three rising green bars, each opening inside the last body', () => {
    expect(of([[10, 11.1, 9.9, 11], [10.8, 12.1, 10.7, 12], [11.8, 13.1, 11.7, 13]], 'threesoldiers')).toHaveLength(1);
  });

  it('three black crows mirror the soldiers', () => {
    expect(of([[13, 13.1, 11.9, 12], [12.2, 12.3, 10.9, 11], [11.2, 11.3, 9.9, 10]], 'threecrows')[0]).toMatchObject({ direction: 'bearish' });
  });

  it('tweezer top: equal highs within 0.05 x ATR, green then red', () => {
    const found = of([...QUIET, [10, 12, 9.9, 11.8], [11.8, 12.01, 10, 10.2]], 'tweezertop');
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ direction: 'bearish', endTime: 16 * 3600 });
  });

  it('tweezers are skipped while ATR is not yet available', () => {
    expect(of([[10, 12, 9.9, 11.8], [11.8, 12.01, 10, 10.2]], 'tweezertop')).toEqual([]);
  });

  it('a zero-range bar yields nothing and no NaN', () => {
    const flat: Bar[] = [[5, 5, 5, 5], [5, 5, 5, 5], [5, 5, 5, 5]];
    expect(run(flat)).toEqual([]);
    expect(JSON.stringify(run([...flat, [5, 6, 4, 5.5]]))).not.toMatch(/NaN|null/);
  });

  it('scans only the last 200 bars', () => {
    const many: Bar[] = Array.from({ length: 250 }, () => [10, 11, 9, 10]);
    const dojis = run(many).filter((f) => f.kind === 'doji');
    expect(dojis).toHaveLength(200);
    expect(Math.min(...dojis.map((f) => f.startTime))).toBe(50 * 3600);
  });
});
