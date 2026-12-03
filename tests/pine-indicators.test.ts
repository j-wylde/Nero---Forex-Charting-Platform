import { describe, expect, it } from 'vitest';
import { getIndicator, defaultParams } from '@/lib/indicators/registry';
import type { Candle } from '@/lib/market/types';
import { requireTimeframe } from '@/lib/market/timeframes';
import { runPineScript } from '@/lib/script/pinets-runner';

/** Wavy prices with real highs, lows and volumes, so every formula has something to chew on. */
const bars: Candle[] = Array.from({ length: 300 }, (_, i) => {
  const close = 100 + Math.sin(i / 8) * 6 + Math.sin(i / 3) * 1.5 + i * 0.03;
  const open = close - Math.cos(i / 5) * 0.8;
  return { time: 1_700_000_000 + i * 3600, open, high: Math.max(open, close) + 0.6 + (i % 4) * 0.1, low: Math.min(open, close) - 0.6 - (i % 3) * 0.1, close, volume: 500 + ((i * 37) % 211) };
});
const run = (source: string) => runPineScript({ source, candles: bars, symbol: 'EURUSD', timeframe: requireTimeframe('1h'), precision: 4, forexDay: true, inputs: {} });

interface Case { id: string; name: string; code: string; /** Native plot key to compare each Pine plot with, by plot index. */ compare?: string[] }

const H = '//@version=6\n';
/** Every built-in indicator written as Pine v6, the way a user would paste it. */
const CASES: Case[] = [
  { id: 'volume', name: 'Volume', compare: ['volume', 'average'], code: `indicator("Volume")\nplot(volume, "Volume", style=plot.style_histogram, color=close >= open ? color.green : color.red)\nplot(ta.sma(volume, 20), "Average")` },
  { id: 'obv', name: 'OBV', compare: ['obv'], code: `indicator("OBV")\nplot(ta.obv, "OBV")` },
  { id: 'mfi', name: 'MFI', compare: ['mfi'], code: `indicator("MFI")\nplot(ta.mfi(hlc3, 14), "MFI")` },
  { id: 'cmf', name: 'CMF', code: `indicator("CMF")\nad = close == high and close == low or high == low ? 0 : ((2 * close - low - high) / (high - low)) * volume\nplot(math.sum(ad, 20) / math.sum(volume, 20), "CMF")` },
  { id: 'vwap', name: 'VWAP', code: `indicator("VWAP", overlay=true)\nplot(ta.vwap(hlc3), "VWAP")` },
  { id: 'sma', name: 'SMA', code: `indicator("SMA", overlay=true)\nplot(ta.sma(close, 20))` },
  { id: 'ema', name: 'EMA', code: `indicator("EMA", overlay=true)\nplot(ta.ema(close, 20))` },
  { id: 'wma', name: 'WMA', code: `indicator("WMA", overlay=true)\nplot(ta.wma(close, 20))` },
  { id: 'hma', name: 'HMA', code: `indicator("HMA", overlay=true)\nplot(ta.hma(close, 20))` },
  { id: 'vwma', name: 'VWMA', code: `indicator("VWMA", overlay=true)\nplot(ta.vwma(close, 20))` },
  { id: 'supertrend', name: 'Supertrend', code: `indicator("Supertrend", overlay=true)\n[st, dir] = ta.supertrend(3, 10)\nplot(st, "Supertrend", color=dir < 0 ? color.green : color.red)` },
  { id: 'ichimoku', name: 'Ichimoku', code: `indicator("Ichimoku", overlay=true)\nd(len) => math.avg(ta.lowest(len), ta.highest(len))\nplot(d(9), "Tenkan")\nplot(d(26), "Kijun")\nplot(math.avg(d(9), d(26)), "Span A", offset=25)\nplot(d(52), "Span B", offset=25)\nplot(close, "Chikou", offset=-25)` },
  { id: 'psar', name: 'Parabolic SAR', code: `indicator("SAR", overlay=true)\nplot(ta.sar(0.02, 0.02, 0.2), "SAR", style=plot.style_circles)` },
  { id: 'alligator', name: 'Alligator', code: `indicator("Alligator", overlay=true)\nplot(ta.sma(hl2, 13), "Jaw", offset=8, color=color.blue)\nplot(ta.sma(hl2, 8), "Teeth", offset=5, color=color.red)\nplot(ta.sma(hl2, 5), "Lips", offset=3, color=color.green)` },
  { id: 'adx', name: 'ADX', code: `indicator("ADX")\n[plus, minus, adx] = ta.dmi(14, 14)\nplot(adx, "ADX")\nplot(plus, "+DI")\nplot(minus, "-DI")` },
  { id: 'aroon', name: 'Aroon', code: `indicator("Aroon")\nplot(100 * (ta.highestbars(high, 15) + 14) / 14, "Up")\nplot(100 * (ta.lowestbars(low, 15) + 14) / 14, "Down")` },
  { id: 'rsi', name: 'RSI', compare: ['rsi'], code: `indicator("RSI")\nplot(ta.rsi(close, 14), "RSI")\nhline(70)\nhline(30)` },
  { id: 'tdi', name: 'TDI', code: `indicator("TDI")\nr = ta.rsi(close, 13)\nbase = ta.sma(r, 34)\nplot(ta.sma(r, 2), "Price", color=color.green)\nplot(ta.sma(r, 7), "Signal", color=color.red)\nplot(base, "Base", color=color.yellow)\nplot(base + 1.6185 * ta.stdev(r, 34), "Upper")\nplot(base - 1.6185 * ta.stdev(r, 34), "Lower")` },
  { id: 'macd', name: 'MACD', code: `indicator("MACD")\n[m, s, h] = ta.macd(close, 12, 26, 9)\nplot(h, "Histogram", style=plot.style_histogram)\nplot(m, "MACD")\nplot(s, "Signal")` },
  { id: 'stoch', name: 'Stochastic', code: `indicator("Stoch")\nk = ta.sma(ta.stoch(close, high, low, 14), 3)\nplot(k, "%K")\nplot(ta.sma(k, 3), "%D")` },
  { id: 'stochrsi', name: 'Stochastic RSI', code: `indicator("StochRSI")\nr = ta.rsi(close, 14)\nk = ta.sma(ta.stoch(r, r, r, 14), 3)\nplot(k, "%K")\nplot(ta.sma(k, 3), "%D")` },
  { id: 'cci', name: 'CCI', code: `indicator("CCI")\nplot(ta.cci(hlc3, 20), "CCI")` },
  { id: 'momentum', name: 'Momentum', code: `indicator("Mom")\nplot(close - close[10], "Mom")` },
  { id: 'roc', name: 'ROC', code: `indicator("ROC")\nplot(ta.roc(close, 12), "ROC")` },
  { id: 'willr', name: 'Williams %R', code: `indicator("%R")\nplot(ta.wpr(14), "%R")` },
  { id: 'bb', name: 'Bollinger Bands', code: `indicator("BB", overlay=true)\n[mid, up, lo] = ta.bb(close, 20, 2)\nplot(mid, "Basis")\nplot(up, "Upper")\nplot(lo, "Lower")` },
  { id: 'keltner', name: 'Keltner', code: `indicator("KC", overlay=true)\n[mid, up, lo] = ta.kc(close, 20, 1.5)\nplot(mid)\nplot(up)\nplot(lo)` },
  { id: 'donchian', name: 'Donchian', code: `indicator("DC", overlay=true)\nu = ta.highest(high, 20)\nl = ta.lowest(low, 20)\nplot(u)\nplot(l)\nplot(math.avg(u, l))` },
  { id: 'atr', name: 'ATR', code: `indicator("ATR")\nplot(ta.atr(14), "ATR")` },
  { id: 'stdev', name: 'StdDev', code: `indicator("StdDev")\nplot(ta.stdev(close, 20), "StdDev")` },
  { id: 'hv', name: 'Historical volatility', code: `indicator("HV")\nplot(100 * ta.stdev(math.log(close / close[1]), 10) * math.sqrt(365), "HV")` },
  { id: 'fvg', name: 'Fair value gap', code: `indicator("FVG", overlay=true)\nbull = low > high[2]\nbear = high < low[2]\nplotshape(bull, "Bullish FVG", style=shape.triangleup, location=location.belowbar, color=color.green)\nplotshape(bear, "Bearish FVG", style=shape.triangledown, location=location.abovebar, color=color.red)` },
  { id: 'killzones', name: 'Sessions', code: `indicator("Sessions", overlay=true)\nlondon = not na(time(timeframe.period, "0700-1000", "UTC"))\nny = not na(time(timeframe.period, "1200-1500", "UTC"))\nbgcolor(london ? color.new(color.blue, 90) : ny ? color.new(color.orange, 90) : na)` },
];

const finite = (xs: readonly number[]) => xs.filter((v) => Number.isFinite(v));

describe('every built-in indicator, written as Pine v6, runs on PineTS', () => {
  for (const c of CASES) {
    it(c.name, async () => {
      const result = await run(H + c.code);
      if (!result.ok) throw new Error(`${result.error.message} (line ${result.error.line})`);
      const { plots, backgrounds, shapes } = result.drawing;
      expect(result.warnings.filter((w) => /error|unsupported|not supported/i.test(w))).toEqual([]);
      // Something must be drawn: a plot with numbers, a shape or a background.
      const drawn = plots.some((p) => finite(p.values).length > 20) || shapes.length > 0 || backgrounds.length > 0;
      expect(drawn, `${c.name} drew nothing`).toBe(true);
      for (const p of plots) {
        expect(p.values).toHaveLength(bars.length);
        expect(p.title, 'internal or unnamed plot leaked').not.toMatch(/^(__|#\d)/);
      }
      if (c.id === 'killzones') expect(backgrounds.length).toBeGreaterThan(0);
      if (c.id === 'rsi') expect(result.drawing.levels.map((l) => l.price).sort()).toEqual([30, 70]);
      // Where the app has the same indicator natively, the two agree.
      const def = c.compare ? getIndicator(c.id) : undefined;
      if (def && c.compare) {
        const native = def.compute(bars, defaultParams(def), { forexDay: true }).plots;
        c.compare.forEach((key, index) => {
          const a = plots[index].values;
          const b = native[key];
          let checked = 0;
          for (let i = 0; i < bars.length; i += 1) {
            if (!Number.isFinite(a[i]) || !Number.isFinite(b[i])) continue;
            checked += 1;
            expect(a[i], `${c.name} ${key} bar ${i}`).toBeCloseTo(b[i], 4);
          }
          expect(checked, `${c.name} ${key} compared nothing`).toBeGreaterThan(100);
        });
      }
    });
  }
});
