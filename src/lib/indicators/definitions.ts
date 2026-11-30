import type { Candle } from '@/lib/market/types';
import * as m from './math';
import type { IndicatorDef, InputDef, Params, PlotDef } from './types';

const C = { blue: '#4c8dff', orange: '#f59f2d', purple: '#a472f0', green: '#22ab94', red: '#f05261', teal: '#26c6da', yellow: '#e8c547', gray: '#8a8f99', pink: '#ec5fa8' };

const int = (key: string, label: string, value: number, min = 1, max = 500): InputDef => ({ key, label, type: 'int', default: value, min, max });
const float = (key: string, label: string, value: number, min = 0.001, max = 100): InputDef => ({ key, label, type: 'float', default: value, min, max });
const source: InputDef = { key: 'source', label: 'Source', type: 'source', default: 'close' };
const line = (key: string, label: string, color: string, extra: Partial<PlotDef> = {}): PlotDef => ({ key, label, color, ...extra });

export const SOURCES = ['close', 'open', 'high', 'low', 'hl2', 'hlc3', 'ohlc4'];

function pick(candles: Candle[], name: unknown): m.Series {
  return candles.map((c) => {
    switch (name) {
      case 'open': return c.open;
      case 'high': return c.high;
      case 'low': return c.low;
      case 'hl2': return (c.high + c.low) / 2;
      case 'hlc3': return (c.high + c.low + c.close) / 3;
      case 'ohlc4': return (c.open + c.high + c.low + c.close) / 4;
      default: return c.close;
    }
  });
}

const hlc = (candles: Candle[]) => ({
  h: candles.map((c) => c.high),
  l: candles.map((c) => c.low),
  c: candles.map((c) => c.close),
  v: candles.map((c) => c.volume),
});

const n = (p: Params, key: string) => Number(p[key]);

function movingAverage(id: string, short: string, name: string, color: string, fn: (src: m.Series, len: number, candles: Candle[]) => m.Series): IndicatorDef {
  return {
    id, short, name, category: 'Trend', pane: 'overlay',
    inputs: [int('length', 'Length', 20), source],
    plots: [line('ma', short, color)],
    compute: (candles, p) => ({ plots: { ma: fn(pick(candles, p.source), n(p, 'length'), candles) } }),
  };
}

function midpoint(h: m.Series, l: m.Series, len: number) {
  return m.map2(m.highest(h, len), m.lowest(l, len), (a, b) => (a + b) / 2);
}

export function supertrend(candles: Candle[], length: number, factor: number) {
  const { h, l, c } = hlc(candles);
  const atr = m.atr(h, l, c, length);
  const up = m.empty(c.length);
  const down = m.empty(c.length);
  let upper = Number.NaN;
  let lower = Number.NaN;
  let trend = 1;
  for (let i = 0; i < c.length; i += 1) {
    if (!Number.isFinite(atr[i])) continue;
    const mid = (h[i] + l[i]) / 2;
    const basicUpper = mid + factor * atr[i];
    const basicLower = mid - factor * atr[i];
    const nextUpper = !Number.isFinite(upper) || basicUpper < upper || c[i - 1] > upper ? basicUpper : upper;
    const nextLower = !Number.isFinite(lower) || basicLower > lower || c[i - 1] < lower ? basicLower : lower;
    if (Number.isFinite(upper)) {
      if (trend < 0 && c[i] > nextUpper) trend = 1;
      else if (trend > 0 && c[i] < nextLower) trend = -1;
    }
    upper = nextUpper;
    lower = nextLower;
    if (trend > 0) up[i] = lower;
    else down[i] = upper;
  }
  return { up, down };
}

export function parabolicSar(candles: Candle[], step: number, max: number): m.Series {
  const out = m.empty(candles.length);
  if (candles.length < 2) return out;
  let long = candles[1].close >= candles[0].close;
  let sar = long ? candles[0].low : candles[0].high;
  let extreme = long ? candles[0].high : candles[0].low;
  let accel = step;
  for (let i = 1; i < candles.length; i += 1) {
    sar += accel * (extreme - sar);
    const prior = candles.slice(Math.max(0, i - 2), i);
    sar = long ? Math.min(sar, ...prior.map((c) => c.low)) : Math.max(sar, ...prior.map((c) => c.high));
    const bar = candles[i];
    if (long ? bar.low <= sar : bar.high >= sar) {
      long = !long;
      // The flipped stop starts at the old extreme, never inside the last two bars.
      const recent = [candles[i - 1], bar];
      sar = long
        ? Math.min(extreme, ...recent.map((c) => c.low))
        : Math.max(extreme, ...recent.map((c) => c.high));
      extreme = long ? bar.high : bar.low;
      accel = step;
    } else if (long ? bar.high > extreme : bar.low < extreme) {
      extreme = long ? bar.high : bar.low;
      accel = Math.min(max, accel + step);
    }
    out[i] = sar;
  }
  return out;
}

export function dmi(candles: Candle[], length: number, smoothing: number) {
  const { h, l, c } = hlc(candles);
  const plusDm = h.map((v, i) => {
    if (i === 0) return Number.NaN;
    const up = v - h[i - 1];
    const down = l[i - 1] - l[i];
    return up > down && up > 0 ? up : 0;
  });
  const minusDm = l.map((v, i) => {
    if (i === 0) return Number.NaN;
    const up = h[i] - h[i - 1];
    const down = l[i - 1] - v;
    return down > up && down > 0 ? down : 0;
  });
  const tr = m.trueRange(h, l, c);
  tr[0] = Number.NaN;
  const atr = m.rma(tr, length);
  const plus = m.map2(m.rma(plusDm, length), atr, (a, b) => (b ? (100 * a) / b : 0 * a));
  const minus = m.map2(m.rma(minusDm, length), atr, (a, b) => (b ? (100 * a) / b : 0 * a));
  const dx = m.map2(plus, minus, (p, q) => (p + q === 0 ? 0 : (100 * Math.abs(p - q)) / (p + q)));
  return { plus, minus, adx: m.rma(dx, smoothing) };
}

export const CORE_INDICATORS: IndicatorDef[] = [
  movingAverage('sma', 'SMA', 'Moving Average (SMA)', C.blue, (s, len) => m.sma(s, len)),
  movingAverage('ema', 'EMA', 'Exponential Moving Average', C.orange, (s, len) => m.ema(s, len)),
  movingAverage('wma', 'WMA', 'Weighted Moving Average', C.purple, (s, len) => m.wma(s, len)),
  movingAverage('hma', 'HMA', 'Hull Moving Average', C.teal, (s, len) => {
    const raw = m.map2(m.wma(s, Math.max(1, Math.floor(len / 2))), m.wma(s, len), (a, b) => 2 * a - b);
    return m.wma(raw, Math.max(1, Math.round(Math.sqrt(len))));
  }),
  movingAverage('vwma', 'VWMA', 'Volume Weighted Moving Average', C.pink, (s, len, candles) => {
    const v = candles.map((c) => c.volume);
    return m.map2(m.sum(m.map2(s, v, (a, b) => a * b), len), m.sum(v, len), (a, b) => (b ? a / b : Number.NaN));
  }),
  {
    id: 'supertrend', short: 'Supertrend', name: 'Supertrend', category: 'Trend', pane: 'overlay',
    inputs: [int('length', 'ATR length', 10), float('factor', 'Factor', 3)],
    plots: [line('up', 'Up trend', C.green, { width: 2, breaks: true }), line('down', 'Down trend', C.red, { width: 2, breaks: true })],
    compute: (candles, p) => ({ plots: supertrend(candles, n(p, 'length'), n(p, 'factor')) }),
  },
  {
    id: 'ichimoku', short: 'Ichimoku', name: 'Ichimoku Cloud', category: 'Trend', pane: 'overlay',
    inputs: [int('conversion', 'Conversion length', 9), int('base', 'Base length', 26), int('spanB', 'Span B length', 52), int('displacement', 'Displacement', 26)],
    plots: [line('conv', 'Conversion', C.blue), line('baseLine', 'Base', C.red), line('lag', 'Lagging span', C.purple), line('a', 'Span A', C.green), line('b', 'Span B', C.orange)],
    fills: [{ a: 'a', b: 'b', color: 'rgba(76,141,255,0.10)' }],
    compute: (candles, p) => {
      const { h, l, c } = hlc(candles);
      const conv = midpoint(h, l, n(p, 'conversion'));
      const baseLine = midpoint(h, l, n(p, 'base'));
      const shift = n(p, 'displacement') - 1;
      return {
        plots: { conv, baseLine, lag: c, a: m.map2(conv, baseLine, (x, y) => (x + y) / 2), b: midpoint(h, l, n(p, 'spanB')) },
        shifts: { lag: -shift, a: shift, b: shift },
      };
    },
  },
  {
    id: 'psar', short: 'SAR', name: 'Parabolic SAR', category: 'Trend', pane: 'overlay',
    inputs: [float('step', 'Step', 0.02, 0.001, 1), float('max', 'Maximum', 0.2, 0.01, 1)],
    plots: [line('sar', 'SAR', C.blue, { style: 'dots' })],
    compute: (candles, p) => ({ plots: { sar: parabolicSar(candles, n(p, 'step'), n(p, 'max')) } }),
  },
  {
    id: 'alligator', short: 'Alligator', name: 'Williams Alligator', category: 'Trend', pane: 'overlay',
    inputs: [int('jaw', 'Jaw length', 13), int('teeth', 'Teeth length', 8), int('lips', 'Lips length', 5)],
    plots: [line('jaw', 'Jaw', C.blue), line('teeth', 'Teeth', C.red), line('lips', 'Lips', C.green)],
    compute: (candles, p) => {
      const src = pick(candles, 'hl2');
      return {
        plots: { jaw: m.rma(src, n(p, 'jaw')), teeth: m.rma(src, n(p, 'teeth')), lips: m.rma(src, n(p, 'lips')) },
        shifts: { jaw: 8, teeth: 5, lips: 3 },
      };
    },
  },
  {
    id: 'adx', short: 'ADX', name: 'Average Directional Index (DMI)', category: 'Trend', pane: 'separate',
    inputs: [int('length', 'DI length', 14), int('smoothing', 'ADX smoothing', 14)],
    plots: [line('adx', 'ADX', C.orange, { width: 2 }), line('plus', '+DI', C.green), line('minus', '−DI', C.red)],
    levels: [25],
    compute: (candles, p) => ({ plots: dmi(candles, n(p, 'length'), n(p, 'smoothing')) }),
  },
  {
    id: 'aroon', short: 'Aroon', name: 'Aroon', category: 'Trend', pane: 'separate',
    inputs: [int('length', 'Length', 14)],
    plots: [line('up', 'Up', C.orange), line('down', 'Down', C.blue)],
    levels: [30, 70],
    compute: (candles, p) => {
      const { h, l } = hlc(candles);
      const len = n(p, 'length');
      const since = (w: number[], target: number) => w.length - 1 - w.lastIndexOf(target);
      return {
        plots: {
          up: m.rolling(h, len + 1, (w) => (100 * (len - since(w, Math.max(...w)))) / len),
          down: m.rolling(l, len + 1, (w) => (100 * (len - since(w, Math.min(...w)))) / len),
        },
      };
    },
  },
  {
    id: 'rsi', short: 'RSI', name: 'Relative Strength Index', category: 'Momentum', pane: 'separate',
    inputs: [int('length', 'Length', 14), source],
    plots: [line('rsi', 'RSI', C.purple)],
    levels: [30, 50, 70],
    compute: (candles, p) => ({ plots: { rsi: m.rsi(pick(candles, p.source), n(p, 'length')) } }),
  },
  {
    id: 'tdi', short: 'TDI', name: 'Traders Dynamic Index', category: 'Momentum', pane: 'separate',
    inputs: [int('rsiLength', 'RSI length', 13), int('priceLength', 'Price line', 2), int('signalLength', 'Signal line', 7), int('bandLength', 'Volatility band', 34), float('deviation', 'Band deviation', 1.6185, 0.1, 5)],
    plots: [line('price', 'Price line', C.green, { width: 2 }), line('signal', 'Signal line', C.red, { width: 2 }), line('base', 'Market base', C.yellow, { width: 2 }), line('upper', 'Upper band', C.blue), line('lower', 'Lower band', C.blue)],
    levels: [32, 50, 68],
    fills: [{ a: 'upper', b: 'lower', color: 'rgba(76,141,255,0.07)' }],
    compute: (candles, p) => {
      const r = m.rsi(pick(candles, 'close'), n(p, 'rsiLength'));
      const base = m.sma(r, n(p, 'bandLength'));
      const dev = m.stdev(r, n(p, 'bandLength'));
      const k = n(p, 'deviation');
      return {
        plots: {
          price: m.sma(r, n(p, 'priceLength')), signal: m.sma(r, n(p, 'signalLength')), base,
          upper: m.map2(base, dev, (b, d) => b + k * d), lower: m.map2(base, dev, (b, d) => b - k * d),
        },
      };
    },
  },
  {
    id: 'macd', short: 'MACD', name: 'MACD', category: 'Momentum', pane: 'separate',
    inputs: [int('fast', 'Fast length', 12), int('slow', 'Slow length', 26), int('signal', 'Signal length', 9), source],
    plots: [line('hist', 'Histogram', C.teal, { style: 'histogram' }), line('macd', 'MACD', C.blue), line('signal', 'Signal', C.orange)],
    levels: [0],
    compute: (candles, p) => {
      const src = pick(candles, p.source);
      const macd = m.map2(m.ema(src, n(p, 'fast')), m.ema(src, n(p, 'slow')), (a, b) => a - b);
      const signal = m.ema(macd, n(p, 'signal'));
      return { plots: { macd, signal, hist: m.map2(macd, signal, (a, b) => a - b) } };
    },
  },
  {
    id: 'stoch', short: 'Stoch', name: 'Stochastic Oscillator', category: 'Momentum', pane: 'separate',
    inputs: [int('length', '%K length', 14), int('smoothK', '%K smoothing', 3), int('smoothD', '%D smoothing', 3)],
    plots: [line('k', '%K', C.blue), line('d', '%D', C.orange)],
    levels: [20, 80],
    compute: (candles, p) => {
      const { h, l, c } = hlc(candles);
      const k = m.sma(m.stochastic(c, h, l, n(p, 'length')), n(p, 'smoothK'));
      return { plots: { k, d: m.sma(k, n(p, 'smoothD')) } };
    },
  },
  {
    id: 'stochrsi', short: 'Stoch RSI', name: 'Stochastic RSI', category: 'Momentum', pane: 'separate',
    inputs: [int('rsiLength', 'RSI length', 14), int('stochLength', 'Stochastic length', 14), int('smoothK', '%K smoothing', 3), int('smoothD', '%D smoothing', 3)],
    plots: [line('k', '%K', C.blue), line('d', '%D', C.orange)],
    levels: [20, 80],
    compute: (candles, p) => {
      const r = m.rsi(pick(candles, 'close'), n(p, 'rsiLength'));
      const k = m.sma(m.stochastic(r, r, r, n(p, 'stochLength')), n(p, 'smoothK'));
      return { plots: { k, d: m.sma(k, n(p, 'smoothD')) } };
    },
  },
  {
    id: 'cci', short: 'CCI', name: 'Commodity Channel Index', category: 'Momentum', pane: 'separate',
    inputs: [int('length', 'Length', 20)],
    plots: [line('cci', 'CCI', C.blue)],
    levels: [-100, 0, 100],
    compute: (candles, p) => ({
      plots: {
        cci: m.rolling(pick(candles, 'hlc3'), n(p, 'length'), (w) => {
          const mean = w.reduce((a, b) => a + b, 0) / w.length;
          const dev = w.reduce((a, b) => a + Math.abs(b - mean), 0) / w.length;
          return dev ? (w[w.length - 1] - mean) / (0.015 * dev) : 0;
        }),
      },
    }),
  },
  {
    id: 'momentum', short: 'Mom', name: 'Momentum', category: 'Momentum', pane: 'separate',
    inputs: [int('length', 'Length', 10), source],
    plots: [line('mom', 'Momentum', C.blue)],
    levels: [0],
    compute: (candles, p) => ({ plots: { mom: m.change(pick(candles, p.source), n(p, 'length')) } }),
  },
  {
    id: 'roc', short: 'ROC', name: 'Rate of Change', category: 'Momentum', pane: 'separate',
    inputs: [int('length', 'Length', 9), source],
    plots: [line('roc', 'ROC %', C.teal)],
    levels: [0],
    compute: (candles, p) => {
      const src = pick(candles, p.source);
      const len = n(p, 'length');
      return { plots: { roc: src.map((v, i) => (i >= len ? (100 * (v - src[i - len])) / src[i - len] : Number.NaN)) } };
    },
  },
  {
    id: 'willr', short: '%R', name: 'Williams %R', category: 'Momentum', pane: 'separate',
    inputs: [int('length', 'Length', 14)],
    plots: [line('r', '%R', C.purple)],
    levels: [-80, -20],
    compute: (candles, p) => {
      const { h, l, c } = hlc(candles);
      return { plots: { r: m.stochastic(c, h, l, n(p, 'length')).map((v) => v - 100) } };
    },
  },
  {
    id: 'bb', short: 'BB', name: 'Bollinger Bands', category: 'Volatility', pane: 'overlay',
    inputs: [int('length', 'Length', 20), float('deviation', 'Std deviations', 2, 0.1, 10), source],
    plots: [line('basis', 'Basis', C.orange), line('upper', 'Upper', C.blue), line('lower', 'Lower', C.blue)],
    fills: [{ a: 'upper', b: 'lower', color: 'rgba(76,141,255,0.07)' }],
    compute: (candles, p) => {
      const src = pick(candles, p.source);
      const basis = m.sma(src, n(p, 'length'));
      const dev = m.stdev(src, n(p, 'length'));
      const k = n(p, 'deviation');
      return { plots: { basis, upper: m.map2(basis, dev, (b, d) => b + k * d), lower: m.map2(basis, dev, (b, d) => b - k * d) } };
    },
  },
  {
    id: 'keltner', short: 'KC', name: 'Keltner Channels', category: 'Volatility', pane: 'overlay',
    inputs: [int('length', 'EMA length', 20), int('atrLength', 'ATR length', 10), float('factor', 'ATR multiple', 2)],
    plots: [line('basis', 'Basis', C.teal), line('upper', 'Upper', C.teal), line('lower', 'Lower', C.teal)],
    fills: [{ a: 'upper', b: 'lower', color: 'rgba(38,198,218,0.07)' }],
    compute: (candles, p) => {
      const { h, l, c } = hlc(candles);
      const basis = m.ema(c, n(p, 'length'));
      const atr = m.atr(h, l, c, n(p, 'atrLength'));
      const k = n(p, 'factor');
      return { plots: { basis, upper: m.map2(basis, atr, (b, a) => b + k * a), lower: m.map2(basis, atr, (b, a) => b - k * a) } };
    },
  },
  {
    id: 'donchian', short: 'DC', name: 'Donchian Channels', category: 'Volatility', pane: 'overlay',
    inputs: [int('length', 'Length', 20)],
    plots: [line('upper', 'Upper', C.blue), line('basis', 'Basis', C.orange), line('lower', 'Lower', C.blue)],
    fills: [{ a: 'upper', b: 'lower', color: 'rgba(76,141,255,0.07)' }],
    compute: (candles, p) => {
      const { h, l } = hlc(candles);
      const upper = m.highest(h, n(p, 'length'));
      const lower = m.lowest(l, n(p, 'length'));
      return { plots: { upper, lower, basis: m.map2(upper, lower, (a, b) => (a + b) / 2) } };
    },
  },
  {
    id: 'atr', short: 'ATR', name: 'Average True Range', category: 'Volatility', pane: 'separate',
    inputs: [int('length', 'Length', 14)],
    plots: [line('atr', 'ATR', C.red)],
    compute: (candles, p) => {
      const { h, l, c } = hlc(candles);
      return { plots: { atr: m.atr(h, l, c, n(p, 'length')) } };
    },
  },
  {
    id: 'stdev', short: 'StdDev', name: 'Standard Deviation', category: 'Volatility', pane: 'separate',
    inputs: [int('length', 'Length', 20, 2), source],
    plots: [line('sd', 'StdDev', C.teal)],
    compute: (candles, p) => ({ plots: { sd: m.stdev(pick(candles, p.source), n(p, 'length')) } }),
  },
  {
    id: 'hv', short: 'HV', name: 'Historical Volatility', category: 'Volatility', pane: 'separate',
    inputs: [int('length', 'Length', 20, 2), int('annual', 'Periods per year', 252, 1, 600000)],
    plots: [line('hv', 'HV %', C.purple)],
    description: 'Annualised deviation of log returns. Set periods per year to match your timeframe.',
    compute: (candles, p) => {
      const returns = candles.map((c, i) => (i ? Math.log(c.close / candles[i - 1].close) : Number.NaN));
      const k = 100 * Math.sqrt(n(p, 'annual'));
      return { plots: { hv: m.stdev(returns, n(p, 'length')).map((v) => v * k) } };
    },
  },
  {
    id: 'volume', short: 'Vol', name: 'Volume', category: 'Volume', pane: 'overlay', volumeScale: true,
    inputs: [int('length', 'Average length', 20)],
    plots: [line('volume', 'Volume', C.gray, { style: 'histogram' }), line('average', 'Average', C.orange)],
    description: 'Forex and CFD providers report tick counts, not traded size.',
    compute: (candles, p) => {
      const { v } = hlc(candles);
      return { plots: { volume: v, average: m.sma(v, n(p, 'length')) } };
    },
  },
  {
    id: 'obv', short: 'OBV', name: 'On Balance Volume', category: 'Volume', pane: 'separate',
    inputs: [],
    plots: [line('obv', 'OBV', C.blue)],
    compute: (candles) => {
      let total = 0;
      return { plots: { obv: candles.map((c, i) => (total += i ? Math.sign(c.close - candles[i - 1].close) * c.volume : 0)) } };
    },
  },
  {
    id: 'mfi', short: 'MFI', name: 'Money Flow Index', category: 'Volume', pane: 'separate',
    inputs: [int('length', 'Length', 14)],
    plots: [line('mfi', 'MFI', C.teal)],
    levels: [20, 80],
    compute: (candles, p) => {
      const tp = pick(candles, 'hlc3');
      const flow = (sign: number) => tp.map((v, i) => (i === 0 ? Number.NaN : Math.sign(v - tp[i - 1]) === sign ? v * candles[i].volume : 0));
      const pos = m.sum(flow(1), n(p, 'length'));
      const neg = m.sum(flow(-1), n(p, 'length'));
      return { plots: { mfi: m.map2(pos, neg, (a, b) => (b === 0 ? (a === 0 ? 50 : 100) : 100 - 100 / (1 + a / b))) } };
    },
  },
  {
    id: 'cmf', short: 'CMF', name: 'Chaikin Money Flow', category: 'Volume', pane: 'separate',
    inputs: [int('length', 'Length', 20)],
    plots: [line('cmf', 'CMF', C.green)],
    levels: [0],
    compute: (candles, p) => {
      const flow = candles.map((c) => (c.high === c.low ? 0 : ((2 * c.close - c.low - c.high) / (c.high - c.low)) * c.volume));
      const v = candles.map((c) => c.volume);
      return { plots: { cmf: m.map2(m.sum(flow, n(p, 'length')), m.sum(v, n(p, 'length')), (a, b) => (b ? a / b : 0)) } };
    },
  },
];
