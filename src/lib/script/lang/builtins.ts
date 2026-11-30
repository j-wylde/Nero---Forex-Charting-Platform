import { periodKey } from '@/lib/indicators/priceAction';
import type { PlotStyle, ShapeStyle } from '../output';
import type { Expr } from './ast';
import { MAX_LOGS, MAX_OFFSET, MAX_PLOTS, MAX_SHAPES, ScriptArray, Tuple, type Interpreter, type Value } from './interpreter';

type Args = Array<Value | undefined>;
export interface Builtin {
  params: string[];
  run(it: Interpreter, args: Args, node: Extract<Expr, { kind: 'call' }>): Value;
  variadic?: boolean;
  /** Named arguments accepted but without effect. */
  ignored?: string[];
}

export const BUILTINS = new Map<string, Builtin>();
export const VARIABLES = new Map<string, (it: Interpreter, index: number) => Value>();
export const CONSTANTS = new Map<string, Value>();

const define = (name: string, params: string, run: Builtin['run'], extra: Partial<Builtin> = {}) =>
  BUILTINS.set(name, { params: params ? params.split(' ') : [], run, ...extra });

// ---------------------------------------------------------------- values

const num = (it: Interpreter, v: Value | undefined, fallback?: number): number => {
  if (v === undefined) return fallback ?? it.fail('An argument is missing');
  return it.number(v);
};
const text = (it: Interpreter, v: Value | undefined, fallback?: string): string => {
  if (v === undefined) return fallback ?? it.fail('A text argument is missing');
  return typeof v === 'string' ? v : it.fail('Text was expected');
};
const required = (it: Interpreter, v: Value | undefined): Value => (v === undefined ? it.fail('An argument is missing') : v);
const length = (it: Interpreter, v: Value | undefined, fallback?: number): number => {
  const n = Math.floor(num(it, v, fallback));
  if (!(n >= 1) || n > MAX_OFFSET) it.fail(`Length must be between 1 and ${MAX_OFFSET}`);
  return n;
};

// ---------------------------------------------------------------- bar data

const bar = (read: (c: { open: number; high: number; low: number; close: number; volume: number; time: number }) => number) =>
  (it: Interpreter, i: number): Value => {
    const c = it.candles[i];
    return c ? read(c) : NaN;
  };

VARIABLES.set('open', bar((c) => c.open));
VARIABLES.set('high', bar((c) => c.high));
VARIABLES.set('low', bar((c) => c.low));
VARIABLES.set('close', bar((c) => c.close));
VARIABLES.set('volume', bar((c) => c.volume));
VARIABLES.set('time', bar((c) => c.time * 1000));
VARIABLES.set('hl2', bar((c) => (c.high + c.low) / 2));
VARIABLES.set('hlc3', bar((c) => (c.high + c.low + c.close) / 3));
VARIABLES.set('ohlc4', bar((c) => (c.open + c.high + c.low + c.close) / 4));
VARIABLES.set('hlcc4', bar((c) => (c.high + c.low + 2 * c.close) / 4));
VARIABLES.set('bar_index', (_it, i) => i);
VARIABLES.set('na', () => NaN);
VARIABLES.set('barstate.isfirst', (_it, i) => i === 0);
VARIABLES.set('barstate.islast', (it, i) => i === it.candles.length - 1);
VARIABLES.set('barstate.isconfirmed', (it, i) => i < it.candles.length - 1);
VARIABLES.set('syminfo.ticker', (it) => it.env.symbol);
VARIABLES.set('syminfo.mintick', (it) => it.env.mintick);
VARIABLES.set('timeframe.period', (it) => it.env.timeframe.id);
VARIABLES.set('strategy.position_size', (it) => it.env.broker.positionSize);
VARIABLES.set('strategy.position_avg_price', (it) => it.env.broker.averagePrice);
VARIABLES.set('strategy.equity', (it) => it.env.broker.equityNow);
VARIABLES.set('strategy.netprofit', (it) => it.env.broker.netProfit);
VARIABLES.set('strategy.opentrades', (it) => it.env.broker.openCount);
VARIABLES.set('strategy.closedtrades', (it) => it.env.broker.trades.length);

/** Clock readings, in UTC unless a zone is given. */
const CLOCK: Record<string, [(d: Date) => number, Intl.DateTimeFormatOptions, string]> = {
  year: [(d) => d.getUTCFullYear(), { year: 'numeric' }, 'year'],
  month: [(d) => d.getUTCMonth() + 1, { month: 'numeric' }, 'month'],
  dayofmonth: [(d) => d.getUTCDate(), { day: 'numeric' }, 'day'],
  dayofweek: [(d) => d.getUTCDay() + 1, { weekday: 'short' }, 'weekday'],
  hour: [(d) => d.getUTCHours(), { hour: 'numeric', hourCycle: 'h23' }, 'hour'],
  minute: [(d) => d.getUTCMinutes(), { minute: 'numeric' }, 'minute'],
};
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const formats = new Map<string, Intl.DateTimeFormat>();

for (const [name, [utc, options, part]] of Object.entries(CLOCK)) {
  VARIABLES.set(name, (it, i) => (it.candles[i] ? utc(new Date(it.candles[i].time * 1000)) : NaN));
  define(name, 'time timezone', (it, [time, zone]) => {
    const at = new Date(num(it, time));
    if (Number.isNaN(at.getTime())) return NaN;
    if (zone === undefined || zone === 'UTC') return utc(at);
    const key = `${name}|${text(it, zone)}`;
    let format = formats.get(key);
    if (!format) {
      try {
        format = new Intl.DateTimeFormat('en-US', { ...options, timeZone: zone as string });
      } catch {
        return it.fail(`Unknown timezone “${zone}”`);
      }
      formats.set(key, format);
    }
    it.tick(20);
    const value = format.formatToParts(at).find((p) => p.type === part)?.value ?? '';
    return name === 'dayofweek' ? WEEKDAYS.indexOf(value) + 1 : Number(value);
  });
}

// ---------------------------------------------------------------- series helpers

/** The last values seen at this call site, newest last, one per bar. */
function window(it: Interpreter, key: string, value: number, size: number): number[] {
  const s = it.state(key, () => ({ bar: -1, values: [] as number[] }));
  if (s.bar === it.i) s.values[s.values.length - 1] = value;
  else {
    s.values.push(value);
    s.bar = it.i;
    it.allocate(1);
    if (s.values.length > MAX_OFFSET + 1) s.values.shift();
  }
  const from = Math.max(0, s.values.length - size);
  it.tick((s.values.length - from) >> 3);
  return s.values.slice(from);
}

/** Running state advanced once per bar, safe to recompute within a bar. */
function recursive<T>(it: Interpreter, key: string, initial: T, step: (previous: T) => T): T {
  const s = it.state(key, () => ({ bar: -1, previous: initial, current: initial }));
  if (s.bar !== it.i) {
    s.previous = s.current;
    s.bar = it.i;
  }
  s.current = step(s.previous);
  return s.current;
}

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
const full = (list: number[], n: number) => list.length === n && list.every((v) => !Number.isNaN(v));
const mean = (list: number[], n: number) => (full(list, n) ? sum(list) / n : NaN);

const sma = (it: Interpreter, key: string, src: number, n: number) => mean(window(it, key, src, n), n);

const ema = (it: Interpreter, key: string, src: number, n: number) =>
  recursive(it, key, NaN, (prev) => (Number.isNaN(src) ? prev : Number.isNaN(prev) ? src : prev + (2 / (n + 1)) * (src - prev)));

/** Wilder smoothing, seeded with a simple average. */
const rma = (it: Interpreter, key: string, src: number, n: number) =>
  recursive(it, key, { count: 0, total: 0, value: NaN }, (p) => {
    if (Number.isNaN(src)) return p;
    if (!Number.isNaN(p.value)) return { ...p, value: (p.value * (n - 1) + src) / n };
    const count = p.count + 1;
    const total = p.total + src;
    return { count, total, value: count === n ? total / n : NaN };
  }).value;

function wma(it: Interpreter, key: string, src: number, n: number) {
  const w = window(it, key, src, n);
  if (!full(w, n)) return NaN;
  let total = 0;
  for (let i = 0; i < n; i += 1) total += w[i] * (i + 1);
  return total / ((n * (n + 1)) / 2);
}

function stdev(it: Interpreter, key: string, src: number, n: number) {
  const w = window(it, key, src, n);
  if (!full(w, n)) return NaN;
  const m = sum(w) / n;
  return Math.sqrt(sum(w.map((v) => (v - m) ** 2)) / n);
}

const highest = (it: Interpreter, key: string, src: number, n: number) => {
  const w = window(it, key, src, n);
  return full(w, n) ? Math.max(...w) : NaN;
};
const lowest = (it: Interpreter, key: string, src: number, n: number) => {
  const w = window(it, key, src, n);
  return full(w, n) ? Math.min(...w) : NaN;
};

/** The value `n` bars ago at this call site. */
const ago = (it: Interpreter, key: string, src: number, n: number) => {
  const w = window(it, key, src, n + 1);
  return w.length === n + 1 ? w[0] : NaN;
};

function trueRange(it: Interpreter) {
  const c = it.candles[it.i];
  const prev = it.candles[it.i - 1];
  return prev ? Math.max(c.high - c.low, Math.abs(c.high - prev.close), Math.abs(c.low - prev.close)) : c.high - c.low;
}
VARIABLES.set('ta.tr', (it, i) => {
  const c = it.candles[i];
  if (!c) return NaN;
  const prev = it.candles[i - 1];
  return prev ? Math.max(c.high - c.low, Math.abs(c.high - prev.close), Math.abs(c.low - prev.close)) : c.high - c.low;
});

const atr = (it: Interpreter, key: string, n: number) => rma(it, key, trueRange(it), n);

function rsi(it: Interpreter, key: string, src: number, n: number) {
  const change = src - ago(it, `${key}c`, src, 1);
  const up = rma(it, `${key}u`, Math.max(change, 0), n);
  const down = rma(it, `${key}d`, Math.max(-change, 0), n);
  if (Number.isNaN(up) || Number.isNaN(down)) return NaN;
  return down === 0 ? 100 : 100 - 100 / (1 + up / down);
}

/** Calls that take an optional source, such as ta.highest(length). */
const sourced = (it: Interpreter, args: Args, fallback: 'high' | 'low'): [number, number] =>
  args[1] === undefined ? [it.candles[it.i][fallback], length(it, args[0])] : [num(it, args[0]), length(it, args[1])];

// ---------------------------------------------------------------- ta.*

const windowed = (name: string, fn: (it: Interpreter, key: string, src: number, n: number) => Value) =>
  define(`ta.${name}`, 'source length', (it, [s, l], node) => fn(it, `${node.id}`, num(it, s), length(it, l)));

windowed('sma', sma);
windowed('ema', ema);
windowed('rma', rma);
windowed('wma', wma);
windowed('rsi', rsi);
windowed('vwma', (it, key, src, n) => {
  const volume = it.candles[it.i].volume;
  const top = sma(it, `${key}t`, src * volume, n);
  const bottom = sma(it, `${key}v`, volume, n);
  return bottom ? top / bottom : NaN;
});
windowed('hma', (it, key, src, n) => {
  const half = wma(it, `${key}h`, src, Math.max(1, Math.floor(n / 2)));
  const whole = wma(it, `${key}w`, src, n);
  return wma(it, `${key}r`, 2 * half - whole, Math.max(1, Math.round(Math.sqrt(n))));
});
windowed('stdev', stdev);
windowed('rising', (it, key, src, n) => {
  const w = window(it, key, src, n + 1);
  return w.length === n + 1 && w.every((v, i) => i === 0 || v > w[i - 1]);
});
windowed('falling', (it, key, src, n) => {
  const w = window(it, key, src, n + 1);
  return w.length === n + 1 && w.every((v, i) => i === 0 || v < w[i - 1]);
});
windowed('cci', (it, key, src, n) => {
  const w = window(it, key, src, n);
  if (!full(w, n)) return NaN;
  const m = sum(w) / n;
  const deviation = sum(w.map((v) => Math.abs(v - m))) / n;
  return deviation ? (src - m) / (0.015 * deviation) : 0;
});
define('ta.wpr', 'length', (it, [l], node) => {
  const n = length(it, l);
  const c = it.candles[it.i];
  const top = highest(it, `${node.id}h`, c.high, n);
  const bottom = lowest(it, `${node.id}l`, c.low, n);
  return top === bottom ? 0 : (-100 * (top - c.close)) / (top - bottom);
});

define('ta.highest', 'source length', (it, args, node) => highest(it, `${node.id}`, ...sourced(it, args, 'high')));
define('ta.lowest', 'source length', (it, args, node) => lowest(it, `${node.id}`, ...sourced(it, args, 'low')));
const extremeOffset = (pick: 'high' | 'low'): Builtin['run'] => (it, args, node) => {
  const [src, n] = sourced(it, args, pick);
  const w = window(it, `${node.id}`, src, n);
  if (!full(w, n)) return NaN;
  const target = pick === 'high' ? Math.max(...w) : Math.min(...w);
  return w.lastIndexOf(target) - (n - 1);
};
define('ta.highestbars', 'source length', extremeOffset('high'));
define('ta.lowestbars', 'source length', extremeOffset('low'));

define('ta.change', 'source length', (it, [s, l], node) => {
  const src = num(it, s);
  return src - ago(it, `${node.id}`, src, length(it, l, 1));
});
define('ta.mom', 'source length', (it, [s, l], node) => {
  const src = num(it, s);
  return src - ago(it, `${node.id}`, src, length(it, l));
});
define('ta.roc', 'source length', (it, [s, l], node) => {
  const src = num(it, s);
  const before = ago(it, `${node.id}`, src, length(it, l));
  return before ? (100 * (src - before)) / before : NaN;
});

const crossing = (test: (a: number, b: number, pa: number, pb: number) => boolean): Builtin['run'] =>
  (it, [x, y], node) => {
    const a = num(it, x);
    const b = num(it, y);
    const pa = ago(it, `${node.id}a`, a, 1);
    const pb = ago(it, `${node.id}b`, b, 1);
    return test(a, b, pa, pb);
  };
define('ta.crossover', 'source1 source2', crossing((a, b, pa, pb) => a > b && pa <= pb));
define('ta.crossunder', 'source1 source2', crossing((a, b, pa, pb) => a < b && pa >= pb));
define('ta.cross', 'source1 source2', crossing((a, b, pa, pb) => (a > b && pa <= pb) || (a < b && pa >= pb)));

define('ta.cum', 'source', (it, [s], node) => {
  const src = num(it, s);
  return recursive(it, `${node.id}`, 0, (total) => total + (Number.isNaN(src) ? 0 : src));
});
define('ta.atr', 'length', (it, [l], node) => atr(it, `${node.id}`, length(it, l)));
define('ta.tr', 'handle_na', (it) => trueRange(it));

define('ta.macd', 'source fastlen slowlen siglen', (it, [s, f, sl, sg], node) => {
  const src = num(it, s);
  const macd = ema(it, `${node.id}f`, src, length(it, f, 12)) - ema(it, `${node.id}s`, src, length(it, sl, 26));
  const signal = ema(it, `${node.id}g`, macd, length(it, sg, 9));
  return new Tuple([macd, signal, macd - signal]);
});
define('ta.bb', 'series length mult', (it, [s, l, m], node) => {
  const src = num(it, s);
  const n = length(it, l);
  const basis = sma(it, `${node.id}m`, src, n);
  const width = num(it, m) * stdev(it, `${node.id}d`, src, n);
  return new Tuple([basis, basis + width, basis - width]);
});
define('ta.stoch', 'source high low length', (it, [s, h, l, len], node) => {
  const n = length(it, len);
  const top = highest(it, `${node.id}h`, num(it, h), n);
  const bottom = lowest(it, `${node.id}l`, num(it, l), n);
  return top === bottom ? NaN : (100 * (num(it, s) - bottom)) / (top - bottom);
});
define('ta.dmi', 'diLength adxSmoothing', (it, [d, a], node) => {
  const n = length(it, d, 14);
  const c = it.candles[it.i];
  const p = it.candles[it.i - 1];
  const up = p ? c.high - p.high : NaN;
  const down = p ? p.low - c.low : NaN;
  const range = rma(it, `${node.id}r`, p ? trueRange(it) : NaN, n);
  const plus = (100 * rma(it, `${node.id}p`, p ? (up > down && up > 0 ? up : 0) : NaN, n)) / range;
  const minus = (100 * rma(it, `${node.id}m`, p ? (down > up && down > 0 ? down : 0) : NaN, n)) / range;
  const total = plus + minus;
  const adx = 100 * rma(it, `${node.id}a`, Math.abs(plus - minus) / (total || 1), length(it, a, 14));
  return new Tuple([plus, minus, adx]);
});
define('ta.supertrend', 'factor atrPeriod', (it, [f, p], node) => {
  const factor = num(it, f);
  const range = atr(it, `${node.id}a`, length(it, p));
  const c = it.candles[it.i];
  const previousClose = it.candles[it.i - 1]?.close ?? c.close;
  const mid = (c.high + c.low) / 2;
  const state = recursive(it, `${node.id}s`, { upper: NaN, lower: NaN, direction: 1 }, (prev) => {
    if (Number.isNaN(range)) return prev;
    let upper = mid + factor * range;
    let lower = mid - factor * range;
    if (!Number.isNaN(prev.upper) && upper > prev.upper && previousClose <= prev.upper) upper = prev.upper;
    if (!Number.isNaN(prev.lower) && lower < prev.lower && previousClose >= prev.lower) lower = prev.lower;
    // As in Pine, -1 is an uptrend and 1 a downtrend.
    let direction = prev.direction;
    if (!Number.isNaN(prev.upper)) direction = prev.direction === 1 ? (c.close > upper ? -1 : 1) : c.close < lower ? 1 : -1;
    return { upper, lower, direction };
  });
  if (Number.isNaN(state.upper)) return new Tuple([NaN, NaN]);
  return new Tuple([state.direction === -1 ? state.lower : state.upper, state.direction]);
});
define('ta.vwap', 'source', (it, [s], node) => {
  const c = it.candles[it.i];
  const src = num(it, s, (c.high + c.low + c.close) / 3);
  const day = periodKey(c.time, 'day', it.env.forexDay);
  const v = recursive(it, `${node.id}`, { day: NaN, value: 0, volume: 0 }, (p) => {
    const fresh = p.day !== day;
    return { day, value: (fresh ? 0 : p.value) + src * c.volume, volume: (fresh ? 0 : p.volume) + c.volume };
  });
  return v.volume ? v.value / v.volume : NaN;
});
define('ta.barssince', 'condition', (it, [cond], node) => {
  const now = it.truthy(required(it, cond));
  return recursive(it, `${node.id}`, NaN, (prev) => (now ? 0 : prev + 1));
});
define('ta.valuewhen', 'condition source occurrence', (it, [cond, s, o], node) => {
  const now = it.truthy(required(it, cond));
  const src = num(it, s);
  const nth = Math.max(0, Math.min(100, Math.floor(num(it, o, 0))));
  const seen = recursive<number[]>(it, `${node.id}`, [], (prev) => (now ? [src, ...prev].slice(0, nth + 1) : prev));
  return seen[nth] ?? NaN;
});
/** A pivot is reported only once the bars to its right exist, so nothing repaints. */
const pivot = (side: 'high' | 'low'): Builtin['run'] => (it, args, node) => {
  const withSource = args[2] !== undefined;
  const src = withSource ? num(it, args[0]) : it.candles[it.i][side];
  const left = length(it, args[withSource ? 1 : 0]);
  const right = length(it, args[withSource ? 2 : 1]);
  const w = window(it, `${node.id}`, src, left + right + 1);
  if (!full(w, left + right + 1)) return NaN;
  const candidate = w[left];
  const beaten = w.some((v, i) => i !== left && (side === 'high' ? (i < left ? v > candidate : v >= candidate) : i < left ? v < candidate : v <= candidate));
  return beaten ? NaN : candidate;
};
define('ta.pivothigh', 'source leftbars rightbars', pivot('high'));
define('ta.pivotlow', 'source leftbars rightbars', pivot('low'));

// ---------------------------------------------------------------- math.*, na, str.*

for (const name of ['abs', 'floor', 'ceil', 'sqrt', 'log', 'log10', 'exp', 'sign'] as const) {
  define(`math.${name}`, 'number', (it, [v]) => Math[name](num(it, v)));
}
define('math.round', 'number precision', (it, [v, p]) => {
  const factor = 10 ** Math.max(0, Math.min(12, Math.floor(num(it, p, 0))));
  return Math.round(num(it, v) * factor) / factor;
});
define('math.round_to_mintick', 'number', (it, [v]) => Math.round(num(it, v) / it.env.mintick) * it.env.mintick);
define('math.pow', 'base exponent', (it, [a, b]) => num(it, a) ** num(it, b));
const variadic = (name: string, fn: (values: number[]) => number) =>
  define(`math.${name}`, '', (it, args) => (args.length ? fn(args.map((a) => num(it, a))) : it.fail(`math.${name}() needs a value`)), { variadic: true });
variadic('max', (v) => Math.max(...v));
variadic('min', (v) => Math.min(...v));
variadic('avg', (v) => sum(v) / v.length);
define('math.sum', 'source length', (it, [s, l], node) => {
  const n = length(it, l);
  const w = window(it, `${node.id}`, num(it, s), n);
  return full(w, n) ? sum(w) : NaN;
});
CONSTANTS.set('math.pi', Math.PI);

define('float', 'x', (it, [v]) => num(it, v));
define('int', 'x', (it, [v]) => Math.trunc(num(it, v)));
define('bool', 'x', (it, [v]) => it.truthy(required(it, v)));

const isNa = (v: Value) => typeof v === 'number' && Number.isNaN(v);
define('na', 'x', (it, [v]) => isNa(required(it, v)));
define('nz', 'source replacement', (it, [v, r]) => {
  const value = required(it, v);
  return isNa(value) ? (r ?? 0) : value;
});

const printable = (it: Interpreter, v: Value, format?: string): string => {
  if (typeof v === 'string') return v;
  if (typeof v === 'boolean') return String(v);
  if (v instanceof ScriptArray) return `[${v.items.slice(0, 20).map((x) => (x instanceof ScriptArray ? '[…]' : printable(it, x))).join(', ')}]`;
  if (v instanceof Tuple) return it.fail('Several values cannot be printed at once');
  if (Number.isNaN(v)) return 'NaN';
  if (format === 'mintick' || format === 'format.mintick') return v.toFixed(Math.max(0, Math.min(12, Math.round(-Math.log10(it.env.mintick)))));
  const places = format && /\.(#+|0+)/.exec(format);
  if (places) return v.toFixed(Math.min(12, places[1].length));
  return String(Math.round(v * 1e8) / 1e8);
};
define('str.tostring', 'value format', (it, [v, f]) => printable(it, required(it, v), f === undefined ? undefined : text(it, f)));
define('str.length', 'string', (it, [v]) => text(it, v).length);
define('str.contains', 'source str', (it, [a, b]) => text(it, a).includes(text(it, b)));
define('str.upper', 'source', (it, [a]) => text(it, a).toUpperCase());
define('str.lower', 'source', (it, [a]) => text(it, a).toLowerCase());
CONSTANTS.set('format.mintick', 'format.mintick');

// ---------------------------------------------------------------- colours

const COLORS: Record<string, string> = {
  aqua: '#00bcd4', black: '#363a45', blue: '#2962ff', fuchsia: '#e040fb', gray: '#787b86', green: '#4caf50',
  lime: '#00e676', maroon: '#880e4f', navy: '#311b92', olive: '#808000', orange: '#ff9800', purple: '#9c27b0',
  red: '#f23645', silver: '#b2b5be', teal: '#089981', white: '#ffffff', yellow: '#fdd835',
};
for (const [name, value] of Object.entries(COLORS)) CONSTANTS.set(`color.${name}`, value);

const hex = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0');
/** Transparency runs from 0 (solid) to 100 (invisible). */
const alpha = (transparency: number) => hex(255 * (1 - Math.max(0, Math.min(100, transparency)) / 100));
const color = (it: Interpreter, v: Value | undefined, fallback: string): string => {
  if (v === undefined) return fallback;
  if (isNa(v)) return '';
  return typeof v === 'string' && /^#([0-9a-f]{6}|[0-9a-f]{8})$/i.test(v) ? v : it.fail('A colour was expected');
};
define('color.new', 'color transp', (it, [c, t]) => {
  const base = color(it, c, '#000000');
  return base && base.slice(0, 7) + alpha(num(it, t, 0));
});
define('color.rgb', 'red green blue transp', (it, [r, g, b, t]) => `#${hex(num(it, r))}${hex(num(it, g))}${hex(num(it, b))}${alpha(num(it, t, 0))}`);

// ---------------------------------------------------------------- arrays

const array = (it: Interpreter, v: Value | undefined): ScriptArray => (v instanceof ScriptArray ? v : it.fail('An array was expected'));
const room = (it: Interpreter, size: number) => {
  if (size > it.limits.arraySize) it.fail(`Arrays are limited to ${it.limits.arraySize} items`);
};
const index = (it: Interpreter, a: ScriptArray, v: Value | undefined, extra = 0): number => {
  let i = Math.floor(num(it, v));
  if (i < 0) i += a.items.length;
  if (!(i >= 0 && i < a.items.length + extra)) it.fail(`Index ${num(it, v)} is outside an array of ${a.items.length}`);
  return i;
};
const make = (it: Interpreter, size: number, fill: Value) => {
  room(it, size);
  it.allocate(size + 1);
  return new ScriptArray(new Array<Value>(size).fill(fill));
};
for (const name of ['new', 'new_float', 'new_int', 'new_bool', 'new_string', 'new_color']) {
  define(`array.${name}`, 'size initial_value', (it, [s, v]) => make(it, Math.max(0, Math.floor(num(it, s, 0))), v ?? (name === 'new_bool' ? false : NaN)));
}
define('array.from', '', (it, args) => {
  room(it, args.length);
  it.allocate(args.length + 1);
  return new ScriptArray(args as Value[]);
}, { variadic: true });
const grow = (it: Interpreter, a: ScriptArray) => {
  room(it, a.items.length + 1);
  it.allocate(1);
};
define('array.push', 'id value', (it, [a, v]) => { const list = array(it, a); grow(it, list); list.items.push(required(it, v)); return NaN; });
define('array.unshift', 'id value', (it, [a, v]) => { const list = array(it, a); grow(it, list); list.items.unshift(required(it, v)); return NaN; });
define('array.insert', 'id index value', (it, [a, i, v]) => {
  const list = array(it, a);
  grow(it, list);
  list.items.splice(index(it, list, i, 1), 0, required(it, v));
  return NaN;
});
define('array.pop', 'id', (it, [a]) => array(it, a).items.pop() ?? it.fail('The array is empty'));
define('array.shift', 'id', (it, [a]) => array(it, a).items.shift() ?? it.fail('The array is empty'));
define('array.remove', 'id index', (it, [a, i]) => { const list = array(it, a); return list.items.splice(index(it, list, i), 1)[0]; });
define('array.get', 'id index', (it, [a, i]) => { const list = array(it, a); return list.items[index(it, list, i)]; });
define('array.set', 'id index value', (it, [a, i, v]) => { const list = array(it, a); list.items[index(it, list, i)] = required(it, v); return NaN; });
define('array.size', 'id', (it, [a]) => array(it, a).items.length);
define('array.clear', 'id', (it, [a]) => { array(it, a).items.length = 0; return NaN; });
define('array.first', 'id', (it, [a]) => array(it, a).items[0] ?? it.fail('The array is empty'));
define('array.last', 'id', (it, [a]) => array(it, a).items.at(-1) ?? it.fail('The array is empty'));
define('array.includes', 'id value', (it, [a, v]) => array(it, a).items.includes(required(it, v)));
define('array.indexof', 'id value', (it, [a, v]) => array(it, a).items.indexOf(required(it, v)));
const numbers = (name: string, fn: (v: number[]) => number) =>
  define(`array.${name}`, 'id', (it, [a]) => {
    const values = array(it, a).items.map((v) => it.number(v)).filter((v) => !Number.isNaN(v));
    it.tick(values.length >> 3);
    return values.length ? fn(values) : NaN;
  });
numbers('sum', sum);
numbers('avg', (v) => sum(v) / v.length);
numbers('max', (v) => v.reduce((a, b) => Math.max(a, b)));
numbers('min', (v) => v.reduce((a, b) => Math.min(a, b)));

// ---------------------------------------------------------------- inputs

function input(
  it: Interpreter, node: number, type: 'int' | 'float' | 'bool' | 'string' | 'color',
  value: Value | undefined, title: Value | undefined, limits: { min?: number; max?: number; options?: string[] } = {},
): Value {
  let definition = it.inputs.get(node);
  if (!definition) {
    const fallback = required(it, value);
    const expected = type === 'bool' ? 'boolean' : type === 'int' || type === 'float' ? 'number' : 'string';
    if (typeof fallback !== expected) it.fail('The default value does not match the input type');
    if (it.inputs.size >= 40) it.fail('A script can declare at most 40 inputs');
    definition = { title: title === undefined ? `Input ${it.inputs.size + 1}` : text(it, title), type, defaultValue: fallback as number, ...limits };
    it.inputs.set(node, definition);
  }
  const chosen = it.env.inputs[definition.title];
  if (chosen === undefined || typeof chosen !== typeof definition.defaultValue) return definition.defaultValue;
  if (typeof chosen === 'number') {
    if (!Number.isFinite(chosen)) return definition.defaultValue;
    const bounded = Math.min(definition.max ?? Infinity, Math.max(definition.min ?? -Infinity, chosen));
    return type === 'int' ? Math.round(bounded) : bounded;
  }
  if (definition.options && !definition.options.includes(chosen as string)) return definition.defaultValue;
  if (type === 'color' && !/^#([0-9a-f]{6}|[0-9a-f]{8})$/i.test(chosen as string)) return definition.defaultValue;
  return chosen;
}

const INPUT_IGNORED = { ignored: ['group', 'tooltip', 'inline', 'confirm', 'display'] };
const bounded = (type: 'int' | 'float') =>
  define(`input.${type}`, 'defval title minval maxval step', (it, [v, t, min, max], node) =>
    input(it, node.id, type, v, t, {
      min: min === undefined ? undefined : num(it, min),
      max: max === undefined ? undefined : num(it, max),
    }), INPUT_IGNORED);
bounded('int');
bounded('float');
define('input.bool', 'defval title', (it, [v, t], node) => input(it, node.id, 'bool', v, t), INPUT_IGNORED);
define('input.color', 'defval title', (it, [v, t], node) => input(it, node.id, 'color', v, t), INPUT_IGNORED);
define('input.string', 'defval title options', (it, [v, t, o], node) =>
  input(it, node.id, 'string', v, t, { options: o instanceof Tuple ? o.items.map((x) => text(it, x)) : undefined }), INPUT_IGNORED);
define('input', 'defval title', (it, [v, t], node) => {
  const value = required(it, v);
  const type = typeof value === 'boolean' ? 'bool' : typeof value === 'string' ? 'string' : Number.isInteger(value) ? 'int' : 'float';
  return input(it, node.id, type, value, t);
}, INPUT_IGNORED);

const SOURCES = ['open', 'high', 'low', 'close', 'hl2', 'hlc3', 'ohlc4', 'hlcc4', 'volume'];
define('input.source', 'defval title', (it, [value, title], node) => {
  let definition = it.inputs.get(node.id);
  if (!definition) {
    const expr = node.args[0] ?? node.named.find(([k]) => k === 'defval')?.[1];
    if (expr?.kind !== 'name' || !SOURCES.includes(expr.name)) return it.fail('input.source() takes a price series such as close');
    definition = { title: title === undefined ? `Input ${it.inputs.size + 1}` : text(it, title), type: 'source', defaultValue: expr.name, options: SOURCES };
    it.inputs.set(node.id, definition);
  }
  const chosen = it.env.inputs[definition.title];
  if (typeof chosen === 'string' && SOURCES.includes(chosen) && chosen !== definition.defaultValue) {
    return VARIABLES.get(chosen)!(it, it.i);
  }
  return required(it, value);
}, INPUT_IGNORED);

// ---------------------------------------------------------------- declaration

define('indicator', 'title shorttitle overlay', (it, [t, , o]) => {
  if (it.i === 0) {
    it.declaration = { title: text(it, t, 'Script'), overlay: o === undefined ? false : it.truthy(o), isStrategy: false };
    it.env.onDeclare?.(it.declaration);
  }
  return NaN;
}, { ignored: ['precision', 'format', 'max_bars_back', 'max_labels_count', 'max_lines_count', 'timeframe'] });

define('strategy', 'title shorttitle overlay initial_capital default_qty_type default_qty_value pyramiding commission_type commission_value', (it, [t, , o, cap, qt, qv, pyr, ct, cv]) => {
  if (it.i === 0) {
    it.declaration = {
      title: text(it, t, 'Strategy'), overlay: o === undefined ? true : it.truthy(o), isStrategy: true,
      initialCapital: cap === undefined ? undefined : num(it, cap),
      defaultQtyType: qt === undefined ? undefined : text(it, qt),
      defaultQtyValue: qv === undefined ? undefined : num(it, qv),
      pyramiding: pyr === undefined ? undefined : num(it, pyr),
      commissionType: ct === undefined ? undefined : text(it, ct),
      commissionValue: cv === undefined ? undefined : num(it, cv),
    };
    it.env.onDeclare?.(it.declaration);
  }
  return NaN;
}, { ignored: ['currency', 'precision', 'max_bars_back', 'slippage', 'calc_on_every_tick', 'process_orders_on_close', 'margin_long', 'margin_short'] });

// ---------------------------------------------------------------- plotting

const PLOT_STYLES: Record<string, PlotStyle> = {
  style_line: 'line', style_linebr: 'line', style_stepline: 'step', style_histogram: 'histogram', style_columns: 'columns', style_circles: 'circles',
};
for (const [key, value] of Object.entries(PLOT_STYLES)) CONSTANTS.set(`plot.${key}`, value);

define('plot', 'series title color linewidth style', (it, [s, t, c, w, st], node) => {
  const key = it.siteKey(node.id);
  let plot = it.plots.get(key);
  const chosen = color(it, c, '#2962ff');
  if (!plot) {
    if (it.plots.size >= MAX_PLOTS) it.fail(`A script can draw at most ${MAX_PLOTS} plots`);
    const base = chosen || '#2962ff';
    const style = st === undefined ? 'line' : text(it, st);
    it.allocate(it.candles.length);
    it.plots.set(key, (plot = {
      title: text(it, t, `Plot ${it.plots.size + 1}`),
      color: base, baseColor: base,
      width: Math.max(1, Math.min(3, Math.round(num(it, w, 1)))) as 1 | 2 | 3,
      style: (Object.values(PLOT_STYLES) as string[]).includes(style) ? (style as PlotStyle) : 'line',
      values: new Array<number>(it.candles.length).fill(NaN),
    }));
  }
  // An na colour hides that part of the plot.
  plot.values[it.i] = chosen ? num(it, s) : NaN;
  if (chosen && chosen !== plot.baseColor && !plot.colors) plot.colors = new Array<string>(it.candles.length).fill(plot.baseColor);
  if (plot.colors && chosen) plot.colors[it.i] = chosen;
  return NaN;
}, { ignored: ['display', 'offset', 'trackprice', 'histbase', 'join', 'editable', 'show_last', 'precision', 'format'] });

define('hline', 'price title color', (it, [p, t, c], node) => {
  const key = it.siteKey(node.id);
  if (!it.levels.has(key)) {
    if (it.levels.size >= 20) it.fail('A script can draw at most 20 horizontal lines');
    const price = num(it, p);
    if (!Number.isNaN(price)) it.levels.set(key, { price, title: text(it, t, ''), color: color(it, c, '#787b86') || '#787b86' });
  }
  return NaN;
}, { ignored: ['linestyle', 'linewidth', 'editable', 'display'] });

const SHAPES: Record<string, ShapeStyle> = {
  triangleup: 'triangleup', triangledown: 'triangledown', arrowup: 'arrowup', arrowdown: 'arrowdown',
  circle: 'circle', cross: 'cross', xcross: 'cross', square: 'square', diamond: 'square', flag: 'square',
  labelup: 'label', labeldown: 'label',
};
for (const [key, value] of Object.entries(SHAPES)) CONSTANTS.set(`shape.${key}`, value);
for (const name of ['abovebar', 'belowbar', 'absolute']) CONSTANTS.set(`location.${name}`, name);
for (const name of ['tiny', 'small', 'normal', 'large', 'huge', 'auto']) CONSTANTS.set(`size.${name}`, name);

function addShape(it: Interpreter, price: number, style: ShapeStyle, location: string, hue: string, label: string) {
  if (!hue) return;
  if (it.shapes.length >= MAX_SHAPES) it.shapes.shift();
  it.shapes.push({
    index: it.i,
    location: location === 'belowbar' || location === 'absolute' ? location : 'abovebar',
    price, style, color: hue, text: label.slice(0, 80),
  });
}

const SHAPE_IGNORED = { ignored: ['size', 'textcolor', 'offset', 'editable', 'show_last', 'display', 'format', 'precision'] };
define('plotshape', 'series title style location color text', (it, [s, , st, loc, c, label]) => {
  const value = required(it, s);
  const location = loc === undefined ? 'abovebar' : text(it, loc);
  const show = location === 'absolute' ? !isNa(value) : it.truthy(value);
  if (show) {
    const style = st === undefined ? 'triangledown' : text(it, st);
    addShape(it, location === 'absolute' ? num(it, value) : NaN, style as ShapeStyle, location, color(it, c, '#2962ff'), text(it, label, ''));
  }
  return NaN;
}, SHAPE_IGNORED);
define('plotchar', 'series title char location color text', (it, [s, , ch, loc, c, label]) => {
  const value = required(it, s);
  const location = loc === undefined ? 'abovebar' : text(it, loc);
  if (location === 'absolute' ? !isNa(value) : it.truthy(value)) {
    addShape(it, location === 'absolute' ? num(it, value) : NaN, 'label', location, color(it, c, '#2962ff'), text(it, ch, '•') + (label === undefined ? '' : ` ${text(it, label)}`));
  }
  return NaN;
}, SHAPE_IGNORED);
define('label.new', 'x y text color', (it, [x, y, t, c]) => {
  const at = Math.round(num(it, x));
  const price = num(it, y);
  if (!Number.isNaN(price) && at >= 0 && at <= it.i) {
    addShape(it, price, 'label', 'absolute', color(it, c, '#2962ff') || '#2962ff', text(it, t, ''));
    if (it.shapes.length) it.shapes[it.shapes.length - 1].index = at;
  }
  return NaN;
}, { ignored: ['style', 'textcolor', 'size', 'xloc', 'yloc', 'tooltip', 'textalign'] });

define('bgcolor', 'color', (it, [c]) => {
  const hue = color(it, c, '');
  if (hue) {
    it.allocate(1);
    // An opaque colour would hide the candles.
    it.backgrounds.push({ index: it.i, color: hue.length === 7 ? `${hue}26` : hue });
  }
  return NaN;
}, { ignored: ['title', 'offset', 'editable', 'show_last', 'display'] });

function trigger(it: Interpreter, key: string, title: string, message: string, on: boolean) {
  let alert = it.alerts.get(key);
  if (!alert) {
    if (it.alerts.size >= 20) it.fail('A script can declare at most 20 alert conditions');
    it.allocate(it.candles.length);
    it.alerts.set(key, (alert = { title, message, triggered: new Array<boolean>(it.candles.length).fill(false) }));
  }
  if (on) {
    alert.triggered[it.i] = true;
    alert.message = message;
  }
}
define('alertcondition', 'condition title message', (it, [c, t, m], node) => {
  const title = text(it, t, `Condition ${node.id}`);
  trigger(it, it.siteKey(node.id), title, text(it, m, title), it.truthy(required(it, c)));
  return NaN;
});
define('alert', 'message', (it, [m], node) => {
  trigger(it, it.siteKey(node.id), `alert() on line ${node.line}`, text(it, m), true);
  return NaN;
}, { ignored: ['freq'] });
CONSTANTS.set('alert.freq_once_per_bar', 'once_per_bar');
CONSTANTS.set('alert.freq_once_per_bar_close', 'once_per_close');

define('log.info', 'message', (it, [m]) => {
  if (it.logs.length >= MAX_LOGS) it.logs.shift();
  it.logs.push(`bar ${it.i}: ${printable(it, required(it, m))}`);
  return NaN;
});

// ---------------------------------------------------------------- strategy

CONSTANTS.set('strategy.long', 'long');
CONSTANTS.set('strategy.short', 'short');
CONSTANTS.set('strategy.fixed', 'fixed');
CONSTANTS.set('strategy.percent_of_equity', 'percent_of_equity');
CONSTANTS.set('strategy.commission.percent', 'percent');
CONSTANTS.set('strategy.commission.cash_per_contract', 'unit');
CONSTANTS.set('strategy.commission.cash_per_order', 'order');

const optional = (it: Interpreter, v: Value | undefined) => {
  if (v === undefined) return undefined;
  const n = num(it, v);
  return Number.isNaN(n) ? undefined : n;
};
const ORDER_IGNORED = { ignored: ['comment', 'alert_message', 'oca_name', 'oca_type', 'comment_profit', 'comment_loss', 'disable_alert'] };
const strategyOnly = (it: Interpreter) => {
  if (!it.declaration.isStrategy) it.fail('Orders need strategy() at the top of the script');
};

define('strategy.entry', 'id direction qty limit stop', (it, [id, d, q, limit, stop]) => {
  strategyOnly(it);
  const direction = text(it, d);
  if (direction !== 'long' && direction !== 'short') it.fail('Direction is strategy.long or strategy.short');
  it.env.broker.entry({ id: text(it, id), direction: direction === 'long' ? 1 : -1, qty: optional(it, q), limit: optional(it, limit), stop: optional(it, stop) });
  return NaN;
}, ORDER_IGNORED);
define('strategy.exit', 'id from_entry qty profit limit loss stop trail_price trail_points trail_offset', (it, [id, from, , profit, limit, loss, stop, trailPrice, trailPoints, trailOffset]) => {
  strategyOnly(it);
  it.env.broker.exit({
    id: text(it, id), fromEntry: text(it, from, ''),
    profit: optional(it, profit), limit: optional(it, limit), loss: optional(it, loss), stop: optional(it, stop),
    trailPrice: optional(it, trailPrice), trailPoints: optional(it, trailPoints), trailOffset: optional(it, trailOffset),
  });
  return NaN;
}, { ignored: [...ORDER_IGNORED.ignored, 'qty_percent'] });
define('strategy.close', 'id', (it, [id]) => { strategyOnly(it); it.env.broker.close(text(it, id)); return NaN; }, { ignored: [...ORDER_IGNORED.ignored, 'qty', 'qty_percent', 'immediately'] });
define('strategy.close_all', '', (it) => { strategyOnly(it); it.env.broker.closeAll(); return NaN; }, { ignored: [...ORDER_IGNORED.ignored, 'immediately'] });
define('strategy.cancel', 'id', (it, [id]) => { strategyOnly(it); it.env.broker.cancel(text(it, id)); return NaN; });
define('strategy.cancel_all', '', (it) => { strategyOnly(it); it.env.broker.cancel(null); return NaN; });

/** Names offered by the editor's autocomplete. */
export const completionNames = () => [...new Set([...BUILTINS.keys(), ...VARIABLES.keys(), ...CONSTANTS.keys()])].sort();
