/** Series are arrays aligned with candles; NaN means "no value yet". */
export type Series = number[];

export const empty = (n: number): Series => new Array<number>(n).fill(Number.NaN);

export function map2(a: Series, b: Series, fn: (x: number, y: number) => number): Series {
  return a.map((x, i) => fn(x, b[i]));
}

/** Index of the first finite value. */
function firstValid(src: Series): number {
  const i = src.findIndex(Number.isFinite);
  return i < 0 ? src.length : i;
}

export function sma(src: Series, length: number): Series {
  const out = empty(src.length);
  let sum = 0;
  let count = 0;
  for (let i = 0; i < src.length; i += 1) {
    if (Number.isFinite(src[i])) {
      sum += src[i];
      count += 1;
    }
    if (i >= length && Number.isFinite(src[i - length])) {
      sum -= src[i - length];
      count -= 1;
    }
    if (count === length) out[i] = sum / length;
  }
  return out;
}

/** Exponential smoothing seeded with a simple average of the first `length` values. */
function smooth(src: Series, length: number, alpha: number): Series {
  const out = empty(src.length);
  const start = firstValid(src);
  const seedAt = start + length - 1;
  if (seedAt >= src.length) return out;
  let value = 0;
  for (let i = start; i <= seedAt; i += 1) value += src[i];
  value /= length;
  out[seedAt] = value;
  for (let i = seedAt + 1; i < src.length; i += 1) {
    if (Number.isFinite(src[i])) value += alpha * (src[i] - value);
    out[i] = value;
  }
  return out;
}

export const ema = (src: Series, length: number) => smooth(src, length, 2 / (length + 1));
/** Wilder's moving average. */
export const rma = (src: Series, length: number) => smooth(src, length, 1 / length);

export function wma(src: Series, length: number): Series {
  const out = empty(src.length);
  const divisor = (length * (length + 1)) / 2;
  for (let i = length - 1; i < src.length; i += 1) {
    let sum = 0;
    for (let k = 0; k < length; k += 1) sum += src[i - k] * (length - k);
    out[i] = sum / divisor;
  }
  return out;
}

export function rolling(src: Series, length: number, fn: (window: number[]) => number): Series {
  const out = empty(src.length);
  for (let i = length - 1; i < src.length; i += 1) {
    const window = src.slice(i - length + 1, i + 1);
    if (window.every(Number.isFinite)) out[i] = fn(window);
  }
  return out;
}

export const highest = (src: Series, n: number) => rolling(src, n, (w) => Math.max(...w));
export const lowest = (src: Series, n: number) => rolling(src, n, (w) => Math.min(...w));
export const sum = (src: Series, n: number) => rolling(src, n, (w) => w.reduce((a, b) => a + b, 0));

/** Population standard deviation, matching common charting defaults. */
export const stdev = (src: Series, n: number) =>
  rolling(src, n, (w) => {
    const mean = w.reduce((a, b) => a + b, 0) / w.length;
    return Math.sqrt(w.reduce((a, b) => a + (b - mean) ** 2, 0) / w.length);
  });

export const change = (src: Series, n = 1): Series =>
  src.map((v, i) => (i >= n ? v - src[i - n] : Number.NaN));

export function rsi(src: Series, length: number): Series {
  const delta = change(src);
  const up = rma(delta.map((d) => (Number.isFinite(d) ? Math.max(d, 0) : d)), length);
  const down = rma(delta.map((d) => (Number.isFinite(d) ? Math.max(-d, 0) : d)), length);
  return map2(up, down, (u, d) => {
    if (!Number.isFinite(u) || !Number.isFinite(d)) return Number.NaN;
    if (d === 0) return u === 0 ? 50 : 100;
    return 100 - 100 / (1 + u / d);
  });
}

export function trueRange(high: Series, low: Series, close: Series): Series {
  return high.map((h, i) =>
    i === 0
      ? h - low[i]
      : Math.max(h - low[i], Math.abs(h - close[i - 1]), Math.abs(low[i] - close[i - 1])),
  );
}

export const atr = (high: Series, low: Series, close: Series, n: number) =>
  rma(trueRange(high, low, close), n);

export function stochastic(src: Series, high: Series, low: Series, n: number): Series {
  const hh = highest(high, n);
  const ll = lowest(low, n);
  return src.map((v, i) => {
    const range = hh[i] - ll[i];
    if (!Number.isFinite(range)) return Number.NaN;
    return range === 0 ? 50 : (100 * (v - ll[i])) / range;
  });
}
