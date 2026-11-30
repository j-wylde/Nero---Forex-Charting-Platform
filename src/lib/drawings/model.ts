import type { Candle } from '@/lib/market/types';
import { uid } from '@/lib/uid';

export type DrawingType =
  | 'trend' | 'ray' | 'extended' | 'arrow' | 'hline' | 'vline' | 'channel'
  | 'rect' | 'fib' | 'long' | 'short' | 'measure' | 'text';

export interface Anchor {
  /** UTC seconds. Anchoring to time keeps drawings in place across timeframes. */
  time: number;
  price: number;
}

export type Dash = 'solid' | 'dashed' | 'dotted';

export interface DrawingStyle {
  color: string;
  width: 1 | 2 | 3 | 4;
  dash: Dash;
}

export type HAlign = 'left' | 'center' | 'right';
export type VAlign = 'top' | 'middle' | 'bottom';

export interface TextStyle {
  /** Empty string follows the line colour. */
  color: string;
  size: number;
  bold: boolean;
  italic: boolean;
  h: HAlign;
  v: VAlign;
}

/** Settings that only some tools use. */
export interface DrawingOptions {
  /** Rectangle and channel background. */
  fill?: boolean;
  fillColor?: string;
  /** 0 to 1. */
  fillOpacity?: number;
  /** Rectangle and channel centre line. */
  middleLine?: boolean;
  middleLineColor?: string;
  middleLineDash?: Dash;
  /** Long and short positions. */
  targetColor?: string;
  stopColor?: string;
  alwaysShowStats?: boolean;
  accountSize?: number;
  riskPercent?: number;
}

export interface Drawing {
  id: string;
  type: DrawingType;
  points: Anchor[];
  style: DrawingStyle;
  locked: boolean;
  hidden: boolean;
  /** Content of a text object, or the label written on a shape. */
  text?: string;
  textStyle?: TextStyle;
  options?: DrawingOptions;
}

/** The look a tool gives to its next drawing. */
export interface ToolDefaults {
  style: DrawingStyle;
  textStyle: TextStyle;
  options: DrawingOptions;
}

/** Each tool remembers its own last used look, independently of the others. */
export type ToolStyles = Partial<Record<DrawingType, ToolDefaults>>;

export const DRAWING_META: Record<DrawingType, { label: string; clicks: number; group: string }> = {
  trend: { label: 'Trend line', clicks: 2, group: 'Lines' },
  ray: { label: 'Ray', clicks: 2, group: 'Lines' },
  extended: { label: 'Extended line', clicks: 2, group: 'Lines' },
  arrow: { label: 'Arrow', clicks: 2, group: 'Lines' },
  hline: { label: 'Horizontal line', clicks: 1, group: 'Lines' },
  vline: { label: 'Vertical line', clicks: 1, group: 'Lines' },
  channel: { label: 'Parallel channel', clicks: 3, group: 'Channels' },
  fib: { label: 'Fibonacci retracement', clicks: 2, group: 'Fibonacci' },
  rect: { label: 'Rectangle', clicks: 2, group: 'Shapes' },
  long: { label: 'Long position', clicks: 1, group: 'Position' },
  short: { label: 'Short position', clicks: 1, group: 'Position' },
  measure: { label: 'Price and date range', clicks: 2, group: 'Measure' },
  text: { label: 'Text', clicks: 1, group: 'Annotation' },
};

export const DRAWING_TYPES = Object.keys(DRAWING_META) as DrawingType[];

const TEXT_CAPABLE: ReadonlySet<DrawingType> = new Set([
  'trend', 'ray', 'extended', 'arrow', 'hline', 'vline', 'channel', 'rect', 'fib', 'text',
]);

export const supportsText = (type: DrawingType) => TEXT_CAPABLE.has(type);
export const isPosition = (type: DrawingType): type is 'long' | 'short' => type === 'long' || type === 'short';

export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.705, 0.786, 1, 1.272, 1.618];
export const TEXT_SIZES = [10, 11, 12, 14, 16, 18, 20, 24, 28, 32];
export const MAX_TEXT = 500;

export const DEFAULT_STYLE: DrawingStyle = { color: '#4c8dff', width: 2, dash: 'solid' };

const BASE_TEXT: TextStyle = { color: '', size: 12, bold: false, italic: false, h: 'center', v: 'top' };

/** Factory look of a tool, before the user changes anything. */
export function factoryDefaults(type: DrawingType): ToolDefaults {
  const defaults: ToolDefaults = { style: { ...DEFAULT_STYLE }, textStyle: { ...BASE_TEXT }, options: {} };
  switch (type) {
    case 'rect':
      defaults.style = { color: '#a472f0', width: 1, dash: 'solid' };
      defaults.textStyle.v = 'middle';
      defaults.options = { fill: true, fillOpacity: 0.12, middleLine: false, middleLineDash: 'dashed' };
      break;
    case 'channel':
      defaults.options = { fill: true, fillOpacity: 0.08, middleLine: false, middleLineDash: 'dashed' };
      break;
    case 'hline':
      defaults.textStyle.h = 'right';
      break;
    case 'fib':
      defaults.style = { color: '#8a8f99', width: 1, dash: 'dashed' };
      break;
    case 'long':
    case 'short':
      defaults.options = { targetColor: '#22ab94', stopColor: '#f05261', alwaysShowStats: false, accountSize: 10_000, riskPercent: 1 };
      break;
    case 'text':
      defaults.textStyle = { ...BASE_TEXT, size: 14, h: 'left', v: 'middle' };
      break;
  }
  return defaults;
}

export function toolDefaults(type: DrawingType, saved?: ToolStyles): ToolDefaults {
  const base = factoryDefaults(type);
  const own = saved?.[type];
  if (!own) return base;
  return {
    style: { ...base.style, ...own.style },
    textStyle: { ...base.textStyle, ...own.textStyle },
    options: { ...base.options, ...own.options },
  };
}

/** The effective look of one drawing, filling in anything older saves lack. */
export function appearance(drawing: Drawing): ToolDefaults {
  const base = factoryDefaults(drawing.type);
  return {
    style: drawing.style,
    textStyle: { ...base.textStyle, ...drawing.textStyle },
    options: { ...base.options, ...drawing.options },
  };
}

export function createDrawing(type: DrawingType, clicks: Anchor[], defaults: ToolDefaults = factoryDefaults(type)): Drawing {
  let points = clicks.slice(0, 3);
  if (isPosition(type)) {
    // Entry and stop are given; the target starts at twice the risk.
    const [entry, second = entry] = clicks;
    const risk = Math.abs(entry.price - second.price) || Math.abs(entry.price) * 0.002 || 1;
    const direction = type === 'long' ? 1 : -1;
    const end = second.time === entry.time ? entry.time + 3600 : second.time;
    points = [
      { time: Math.min(entry.time, end), price: entry.price },
      { time: Math.max(entry.time, end), price: entry.price - direction * risk },
      { time: Math.max(entry.time, end), price: entry.price + direction * risk * 2 },
    ];
  }
  return {
    id: uid(),
    type,
    points,
    style: { ...defaults.style },
    textStyle: { ...defaults.textStyle },
    options: { ...defaults.options },
    locked: false,
    hidden: false,
    ...(type === 'text' ? { text: 'Text' } : {}),
  };
}

/** Shapes spanned by two opposite corners, resized from any corner or side. */
export const isBox = (type: DrawingType) => type === 'rect' || type === 'measure';

/**
 * What each box handle moves: which point supplies the time and which the price
 * (null leaves it alone). 0–3 are corners, 4–7 the middles of the sides.
 */
export const BOX_HANDLES: ReadonlyArray<{ time: 0 | 1 | null; price: 0 | 1 | null }> = [
  { time: 0, price: 0 }, { time: 1, price: 1 }, { time: 1, price: 0 }, { time: 0, price: 1 },
  { time: null, price: 0 }, { time: null, price: 1 }, { time: 0, price: null }, { time: 1, price: null },
];

/** Handle of a position tool that changes only its width. */
export const POSITION_WIDTH_HANDLE = 3;

/**
 * Applies a drag of one handle, keeping position tools geometrically valid.
 * Position handles: 0 entry (price and left edge), 1 stop price, 2 target
 * price, 3 right edge. Stop and target never move each other or the width.
 */
export function moveHandle(drawing: Drawing, index: number, to: Anchor): Drawing {
  const points = drawing.points.map((p) => ({ ...p }));
  if (isBox(drawing.type) && points.length > 1) {
    const handle = BOX_HANDLES[index];
    if (!handle) return drawing;
    if (handle.time !== null) points[handle.time].time = to.time;
    if (handle.price !== null) points[handle.price].price = to.price;
    return { ...drawing, points };
  }
  if (!isPosition(drawing.type)) {
    points[index] = to;
    return { ...drawing, points };
  }
  const [entry, stop, target] = points;
  const direction = drawing.type === 'long' ? 1 : -1;
  const above = (a: number, b: number) => (a - b) * direction > 0;
  if (index === 0) {
    if (above(to.price, stop.price) && above(target.price, to.price)) entry.price = to.price;
    if (to.time < stop.time) entry.time = to.time;
  } else if (index === 1) {
    if (above(entry.price, to.price)) stop.price = to.price;
  } else if (index === 2) {
    if (above(to.price, entry.price)) target.price = to.price;
  } else if (to.time > entry.time) {
    stop.time = to.time;
    target.time = to.time;
  }
  return { ...drawing, points };
}

export function riskReward(drawing: Drawing) {
  const [entry, stop, target] = drawing.points;
  const risk = Math.abs(entry.price - stop.price);
  const reward = Math.abs(target.price - entry.price);
  return {
    risk,
    reward,
    ratio: risk ? reward / risk : 0,
    riskPercent: entry.price ? (risk / entry.price) * 100 : 0,
    rewardPercent: entry.price ? (reward / entry.price) * 100 : 0,
  };
}

export interface PositionOutcome {
  state: 'pending' | 'open' | 'target' | 'stop';
  /** Time and price where the position closed, or the latest bar if open. */
  time: number;
  price: number;
  /** Signed price move in the position's favour. */
  move: number;
}

/**
 * What the loaded bars say happened to a position between its left and right
 * edge, assuming a fill at the entry price from the first bar. When one bar
 * touches both levels the stop is counted, since the order inside it is unknown.
 */
export function positionOutcome(drawing: Drawing, candles: Candle[]): PositionOutcome {
  const [entry, stop, target] = drawing.points;
  const long = drawing.type === 'long';
  let low = 0;
  let high = candles.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (candles[mid].time < entry.time) low = mid + 1;
    else high = mid;
  }
  let last: Candle | null = null;
  const result = (state: PositionOutcome['state'], time: number, price: number): PositionOutcome => ({
    state, time, price, move: (price - entry.price) * (long ? 1 : -1),
  });
  for (let i = low; i < candles.length && candles[i].time <= stop.time; i += 1) {
    const bar = candles[i];
    if (long ? bar.low <= stop.price : bar.high >= stop.price) return result('stop', bar.time, stop.price);
    if (long ? bar.high >= target.price : bar.low <= target.price) return result('target', bar.time, target.price);
    last = bar;
  }
  return last ? result('open', last.time, last.close) : result('pending', entry.time, entry.price);
}

const finite = (v: unknown) => typeof v === 'number' && Number.isFinite(v);

/** Validates data read from storage or the database. */
export function isDrawing(value: unknown): value is Drawing {
  const d = value as Drawing;
  return Boolean(
    d && typeof d.id === 'string' && d.type in DRAWING_META &&
      Array.isArray(d.points) && d.points.length > 0 && d.points.every((p) => p && finite(p.time) && finite(p.price)) &&
      d.style && typeof d.style.color === 'string' &&
      (!isPosition(d.type) || d.points.length === 3) &&
      (d.text === undefined || typeof d.text === 'string') &&
      (d.textStyle === undefined || typeof d.textStyle === 'object') &&
      (d.options === undefined || typeof d.options === 'object'),
  );
}
