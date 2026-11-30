import * as m from '@/lib/indicators/math';
import type { Candle } from '@/lib/market/types';

export interface ScreenValues {
  price: number;
  /** Percent versus the previous bar's close. */
  change: number;
  volume: number;
  rsi: number;
  /** Average true range as a percent of price: a volatility measure. */
  atr: number;
  /** Percent above (positive) or below each moving average. */
  sma50: number;
  sma200: number;
  ema50: number;
  ema200: number;
  /** MACD line minus its signal line. */
  macd: number;
  /** 1 crossed above the signal on the latest bar, -1 below, 0 neither. */
  macdCross: number;
  /** -1 (every vote sells) to 1 (every vote buys). */
  rating: number;
}

export type Field = keyof ScreenValues;

export const FIELDS: Record<Field, string> = {
  price: 'Price',
  change: 'Change %',
  volume: 'Volume',
  rsi: 'RSI (14)',
  atr: 'Volatility (ATR %)',
  sma50: 'Distance from SMA 50 %',
  sma200: 'Distance from SMA 200 %',
  ema50: 'Distance from EMA 50 %',
  ema200: 'Distance from EMA 200 %',
  macd: 'MACD minus signal',
  macdCross: 'MACD cross (1 up, -1 down)',
  rating: 'Technical rating (-1 to 1)',
};

export interface Filter {
  field: Field;
  op: '>' | '<' | '=';
  value: number;
}

export const PRESETS: Array<{ name: string; filter: Filter }> = [
  { name: 'RSI oversold', filter: { field: 'rsi', op: '<', value: 30 } },
  { name: 'RSI overbought', filter: { field: 'rsi', op: '>', value: 70 } },
  { name: 'Above SMA 200', filter: { field: 'sma200', op: '>', value: 0 } },
  { name: 'Below SMA 200', filter: { field: 'sma200', op: '<', value: 0 } },
  { name: 'MACD crossed up', filter: { field: 'macdCross', op: '=', value: 1 } },
  { name: 'MACD crossed down', filter: { field: 'macdCross', op: '=', value: -1 } },
  { name: 'Rated buy', filter: { field: 'rating', op: '>', value: 0.1 } },
  { name: 'Rated sell', filter: { field: 'rating', op: '<', value: -0.1 } },
];

/** A value that cannot be computed never passes a filter. */
export function passes(values: ScreenValues, filters: Filter[]): boolean {
  return filters.every(({ field, op, value }) => {
    const v = values[field];
    if (!Number.isFinite(v) || !Number.isFinite(value)) return false;
    return op === '>' ? v > value : op === '<' ? v < value : v === value;
  });
}

export function ratingLabel(rating: number): string {
  if (!Number.isFinite(rating)) return '—';
  if (rating > 0.5) return 'Strong buy';
  if (rating > 0.1) return 'Buy';
  if (rating >= -0.1) return 'Neutral';
  if (rating >= -0.5) return 'Sell';
  return 'Strong sell';
}

const AVERAGES = [10, 20, 50, 100, 200];

export function screenValues(candles: Candle[]): ScreenValues {
  const close = candles.map((c) => c.close);
  const high = candles.map((c) => c.high);
  const low = candles.map((c) => c.low);
  const n = candles.length - 1;
  const price = close[n] ?? NaN;
  const last = (s: number[], back = 0) => s[n - back] ?? NaN;
  const distance = (s: number[]) => ((price - last(s)) / last(s)) * 100;

  const smas = AVERAGES.map((len) => m.sma(close, len));
  const emas = AVERAGES.map((len) => m.ema(close, len));
  const rsi = last(m.rsi(close, 14));
  const line = m.map2(m.ema(close, 12), m.ema(close, 26), (a, b) => a - b);
  const signal = m.ema(line, 9);
  const histogram = m.map2(line, signal, (a, b) => a - b);
  const now = last(histogram);
  const before = last(histogram, 1);
  const stochastic = last(m.stochastic(close, high, low, 14));
  const momentum = price - (close[n - 10] ?? NaN);

  // Each vote is +1 buy, -1 sell or 0 neutral; unavailable inputs do not vote.
  const votes: number[] = [];
  const vote = (value: number, result: number) => Number.isFinite(value) && votes.push(result);
  for (const series of [...smas, ...emas]) vote(last(series), Math.sign(price - last(series)));
  vote(rsi, rsi < 30 ? 1 : rsi > 70 ? -1 : 0);
  vote(stochastic, stochastic < 20 ? 1 : stochastic > 80 ? -1 : 0);
  vote(now, Math.sign(now));
  vote(momentum, Math.sign(momentum));

  return {
    price,
    change: ((price - last(close, 1)) / last(close, 1)) * 100,
    volume: candles[n]?.volume || NaN,
    rsi,
    atr: (last(m.atr(high, low, close, 14)) / price) * 100,
    sma50: distance(smas[2]),
    sma200: distance(smas[4]),
    ema50: distance(emas[2]),
    ema200: distance(emas[4]),
    macd: now,
    macdCross: Number.isFinite(now) && Number.isFinite(before) ? (now > 0 && before <= 0 ? 1 : now < 0 && before >= 0 ? -1 : 0) : NaN,
    rating: votes.length >= 8 ? votes.reduce((a, b) => a + b, 0) / votes.length : NaN,
  };
}
