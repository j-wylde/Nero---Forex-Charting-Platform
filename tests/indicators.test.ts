import { describe, expect, it } from 'vitest';
import * as talib from 'ta-lib';
import talibPackage from 'ta-lib/package.json';
import * as m from '@/lib/indicators/math';
import { createInstance, defaultParams, getIndicator, INDICATORS, sanitizeParams, searchIndicators } from '@/lib/indicators/registry';
import { fairValueGaps, newYorkOffset, periodKey, periodLevels, sessionBoxes } from '@/lib/indicators/priceAction';
import type { Candle } from '@/lib/market/types';
import fixture from './fixtures/candles.json';

const candles = fixture.candles as Candle[];

const close = candles.map((c) => c.close);
const hl = { high: candles.map((c) => c.high), low: candles.map((c) => c.low) };
const hlc = { ...hl, close };
const hlcv = { ...hlc, volume: candles.map((c) => c.volume) };
/** One entry per candle: null until TA-Lib's first value. */
const perCandle = (begIdx: number, values: Float64Array): Array<number | null> =>
  candles.map((_, i) => (i < begIdx ? null : values[i - begIdx]));
const series = (r: { begIdx: number; values: Float64Array }) => perCandle(r.begIdx, r.values);

const macd = talib.macd(close, { fastPeriod: 12, slowPeriod: 26, signalPeriod: 9 });
const bb = talib.bbands(close, { timePeriod: 20, nbDevUp: 2, nbDevDn: 2, maType: talib.MAType.SMA });
const stoch = talib.stoch(hlc, { fastKPeriod: 14, slowKPeriod: 3, slowKMaType: talib.MAType.SMA, slowDPeriod: 3, slowDMaType: talib.MAType.SMA });
const aroon = talib.aroon(hl, { timePeriod: 14 });
const reference: Record<string, Array<number | null>> = {
  sma: series(talib.sma(close, { timePeriod: 20 })), ema: series(talib.ema(close, { timePeriod: 20 })), wma: series(talib.wma(close, { timePeriod: 20 })),
  rsi: series(talib.rsi(close, { timePeriod: 14 })),
  macd: perCandle(macd.begIdx, macd.outMacd), macdSignal: perCandle(macd.begIdx, macd.outMacdSignal), macdHist: perCandle(macd.begIdx, macd.outMacdHist),
  bbUpper: perCandle(bb.begIdx, bb.outUpperBand), bbBasis: perCandle(bb.begIdx, bb.outMiddleBand), bbLower: perCandle(bb.begIdx, bb.outLowerBand),
  stochK: perCandle(stoch.begIdx, stoch.outSlowK), stochD: perCandle(stoch.begIdx, stoch.outSlowD),
  atr: series(talib.atr(hlc, { timePeriod: 14 })), cci: series(talib.cci(hlc, { timePeriod: 20 })),
  willr: series(talib.willr(hlc, { timePeriod: 14 })), mom: series(talib.mom(close, { timePeriod: 10 })),
  roc: series(talib.roc(close, { timePeriod: 9 })), mfi: series(talib.mfi(hlcv, { timePeriod: 14 })),
  adx: series(talib.adx(hlc, { timePeriod: 14 })), plusDi: series(talib.plusDi(hlc, { timePeriod: 14 })),
  minusDi: series(talib.minusDi(hlc, { timePeriod: 14 })),
  aroonUp: perCandle(aroon.begIdx, aroon.outAroonUp), aroonDown: perCandle(aroon.begIdx, aroon.outAroonDown),
  sar: series(talib.sar(hl, { acceleration: 0.02, maximum: 0.2 })), stdev: series(talib.stddev(close, { timePeriod: 20, nbDev: 1 })),
  obv: series(talib.obv(close, { volume: hlcv.volume })),
};

const run = (id: string, data: Candle[] = candles, params = {}) => {
  const def = getIndicator(id)!;
  return def.compute(data, { ...defaultParams(def), ...params }, { forexDay: false });
};

/** Compares from `from` onwards; recursive indicators need warm-up because seeds differ. */
function matches(actual: number[], name: string, from: number, tolerance = 1e-6) {
  const expected = reference[name];
  let compared = 0;
  for (let i = from; i < expected.length; i += 1) {
    if (expected[i] === null) continue;
    expect(Math.abs(actual[i] - expected[i]!), `${name} at ${i}: ${actual[i]} vs ${expected[i]}`).toBeLessThan(tolerance);
    compared += 1;
  }
  expect(compared).toBeGreaterThan(100);
}

describe(`indicators against TA-Lib ${talibPackage.version}`, () => {
  it('moving averages', () => {
    matches(run('sma').plots.ma, 'sma', 0);
    matches(run('ema').plots.ma, 'ema', 0);
    matches(run('wma').plots.ma, 'wma', 0);
  });
  it('RSI', () => matches(run('rsi').plots.rsi, 'rsi', 0));
  it('MACD', () => {
    const { macd, signal, hist } = run('macd').plots;
    matches(macd, 'macd', 250);
    matches(signal, 'macdSignal', 250);
    matches(hist, 'macdHist', 250);
  });
  it('Bollinger Bands and standard deviation', () => {
    const { upper, basis, lower } = run('bb').plots;
    matches(upper, 'bbUpper', 0);
    matches(basis, 'bbBasis', 0);
    matches(lower, 'bbLower', 0);
    matches(run('stdev').plots.sd, 'stdev', 0);
  });
  it('stochastic, Williams %R and CCI', () => {
    const { k, d } = run('stoch').plots;
    matches(k, 'stochK', 0);
    matches(d, 'stochD', 0);
    matches(run('willr').plots.r, 'willr', 0);
    matches(run('cci').plots.cci, 'cci', 0);
  });
  it('momentum, rate of change, MFI and Aroon', () => {
    matches(run('momentum').plots.mom, 'mom', 0);
    matches(run('roc').plots.roc, 'roc', 0);
    matches(run('mfi').plots.mfi, 'mfi', 0);
    matches(run('aroon').plots.up, 'aroonUp', 0);
    matches(run('aroon').plots.down, 'aroonDown', 0);
  });
  it('ATR and DMI after warm-up', () => {
    matches(run('atr').plots.atr, 'atr', 250);
    const { adx, plus, minus } = run('adx').plots;
    matches(plus, 'plusDi', 300);
    matches(minus, 'minusDi', 300);
    matches(adx, 'adx', 400);
  });
  it('Parabolic SAR after the first reversals', () => matches(run('psar').plots.sar, 'sar', 100));
  it('OBV differs only by its starting offset', () => {
    const obv = run('obv').plots.obv;
    const expected = reference.obv as number[];
    for (let i = 1; i < obv.length; i += 1) expect(obv[i] - obv[i - 1]).toBeCloseTo(expected[i] - expected[i - 1], 6);
  });
});

describe('indicator behaviour', () => {
  it('TDI follows its published construction', () => {
    const { price, signal, base, upper, lower } = run('tdi').plots;
    const rsi = m.rsi(candles.map((c) => c.close), 13);
    const i = 300;
    const mean = (n: number) => rsi.slice(i - n + 1, i + 1).reduce((a, b) => a + b, 0) / n;
    const deviation = Math.sqrt(rsi.slice(i - 33, i + 1).reduce((a, v) => a + (v - mean(34)) ** 2, 0) / 34);
    expect(price[i]).toBeCloseTo(mean(2), 9);
    expect(signal[i]).toBeCloseTo(mean(7), 9);
    expect(base[i]).toBeCloseTo(mean(34), 9);
    expect(upper[i]).toBeCloseTo(mean(34) + 1.6185 * deviation, 9);
    expect(lower[i]).toBeCloseTo(mean(34) - 1.6185 * deviation, 9);
  });

  it('Supertrend shows exactly one side per bar', () => {
    const { up, down } = run('supertrend').plots;
    for (let i = 20; i < candles.length; i += 1) expect(Number.isFinite(up[i])).not.toBe(Number.isFinite(down[i]));
  });

  it.each(INDICATORS.map((d) => d.id))('%s returns aligned, finite-or-empty output', (id) => {
    const output = run(id);
    for (const plot of getIndicator(id)!.plots) {
      const series = output.plots[plot.key];
      expect(series, plot.key).toHaveLength(candles.length);
      expect(series.every((v) => Number.isNaN(v) || Number.isFinite(v))).toBe(true);
    }
    expect(() => run(id, [])).not.toThrow();
    expect(() => run(id, candles.slice(0, 3))).not.toThrow();
  });

  it.each(INDICATORS.map((d) => d.id))('%s never changes past values when new bars arrive (except unclosed-gap tools)', (id) => {
    const def = getIndicator(id)!;
    const short = run(id, candles.slice(0, 400));
    const long = run(id, candles);
    for (const plot of def.plots) {
      for (let i = 0; i < 400; i += 1) {
        const a = short.plots[plot.key][i];
        const b = long.plots[plot.key][i];
        if (Number.isNaN(a)) expect(b).toBeNaN();
        else expect(b).toBeCloseTo(a, 8);
      }
    }
  });

  it('clamps saved parameters', () => {
    const def = getIndicator('sma')!;
    expect(sanitizeParams(def, { length: 1e9, source: 5 })).toEqual({ length: 500, source: 'close' });
    expect(sanitizeParams(def, { length: Number.NaN })).toEqual({ length: 20, source: 'close' });
  });

  it('gives each instance independent settings', () => {
    const a = createInstance('ema');
    const b = createInstance('ema');
    a.params.length = 50;
    expect(a.uid).not.toBe(b.uid);
    expect(b.params.length).toBe(20);
  });
});

const bar = (time: number, low: number, high: number, open = low, close = high): Candle => ({ time, open, high, low, close, volume: 1 });
const utc = (iso: string) => Date.parse(iso) / 1000;

describe('ICT tools', () => {
  it('uses New York time across daylight saving', () => {
    expect(newYorkOffset(utc('2026-01-15T12:00:00Z'))).toBe(-5 * 3600);
    expect(newYorkOffset(utc('2026-07-15T12:00:00Z'))).toBe(-4 * 3600);
    expect(newYorkOffset(utc('2026-07-15T00:30:00Z'))).toBe(-4 * 3600);
  });

  it('rolls the forex day at 17:00 New York', () => {
    const before = utc('2026-01-13T21:59:00Z');
    const after = utc('2026-01-13T22:00:00Z');
    expect(periodKey(after, 'day', true)).toBe(periodKey(before, 'day', true) + 1);
    expect(periodKey(after, 'day', false)).toBe(periodKey(before, 'day', false));
  });

  it('reports only completed previous periods', () => {
    const day = (d: number, h: number) => utc(`2026-03-0${d}T0${h}:00:00Z`);
    const data = [bar(day(2, 5), 90, 200), bar(day(3, 1), 10, 20), bar(day(3, 2), 5, 25), bar(day(4, 1), 30, 40)];
    const levels = periodLevels(data, 'day', false);
    // The first loaded day may be partial, so nothing is derived from it.
    expect(levels.high.slice(0, 3).every(Number.isNaN)).toBe(true);
    expect(levels.high[3]).toBe(25);
    expect(levels.low[3]).toBe(5);
    expect(levels.open[1]).toBe(10);
    expect(levels.open[3]).toBe(30);
  });

  it('finds a bullish fair value gap and closes it when filled', () => {
    const gap = [bar(1, 9, 10), bar(2, 10, 14), bar(3, 12, 15)];
    expect(fairValueGaps(gap, 10, false)).toMatchObject([{ bottom: 10, top: 12, toTime: null, fromTime: 2 }]);
    const filled = [...gap, bar(4, 9.5, 13)];
    expect(fairValueGaps(filled, 10, false)).toHaveLength(0);
    expect(fairValueGaps(filled, 10, true)[0].toTime).toBe(4);
  });

  it('boxes the London kill zone from its bars only', () => {
    // 02:00–05:00 New York in January is 07:00–10:00 UTC.
    const data = ['06', '07', '08', '09', '10'].map((h, i) => bar(utc(`2026-01-14T${h}:00:00Z`), 100 - i, 110 + i));
    const boxes = sessionBoxes(data, new Set(['london']), 10);
    expect(boxes).toHaveLength(1);
    expect(boxes[0]).toMatchObject({ top: 113, bottom: 97, fromTime: data[1].time, toTime: data[3].time });
  });
});

describe('large data', () => {
  it('computes every indicator over 50,000 bars quickly', () => {
    const many = Array.from({ length: 50_000 }, (_, i) => ({ ...candles[i % candles.length], time: 1_600_000_000 + i * 60 }));
    const started = performance.now();
    for (const def of INDICATORS) run(def.id, many);
    const elapsed = performance.now() - started;
    console.info(`all ${INDICATORS.length} indicators over 50k bars: ${elapsed.toFixed(0)} ms`);
    expect(elapsed).toBeLessThan(8000);
  });
});

describe('indicator search', () => {
  it('puts an exact name ahead of partial matches', () => {
    expect(searchIndicators('volume')[0].id).toBe('volume');
    expect(searchIndicators('rsi')[0].id).toBe('rsi');
    expect(searchIndicators('fair value')[0].id).toBe('fvg');
    expect(searchIndicators('zzz')).toEqual([]);
  });

  it('marks exactly the price action studies as depending on real bar times', () => {
    const timed = INDICATORS.filter((d) => d.timeBased).map((d) => d.id);
    expect(timed).toEqual(expect.arrayContaining(['vwap', 'fvg', 'killzones', 'levels-day']));
    expect(getIndicator('ema')?.timeBased).toBeUndefined();
  });
});
