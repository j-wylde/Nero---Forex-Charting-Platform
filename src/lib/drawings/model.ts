import type { Candle } from '@/lib/market/types';
import { uid } from '@/lib/uid';
import type { Visibility } from './visibility';

export type DrawingType =
  | 'trend' | 'ray' | 'info' | 'extended' | 'angle' | 'hline' | 'hray' | 'vline' | 'cross' | 'arrow' | 'channel'
  | 'fib' | 'fibext' | 'fibchannel' | 'fibtime' | 'gannfan'
  | 'xabcd' | 'abcd' | 'headshoulders' | 'elliott' | 'correction'
  | 'long' | 'short' | 'measure' | 'pricerange' | 'daterange'
  | 'brush' | 'highlighter' | 'rect' | 'circle' | 'ellipse' | 'triangle' | 'path'
  | 'text' | 'callout' | 'pricelabel' | 'arrowup' | 'arrowdown' | 'flag' | 'sticker';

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

/** One ratio of a Fibonacci or Gann tool. */
export interface Level {
  value: number;
  color: string;
  on: boolean;
}

/** Settings that only some tools use. */
export interface DrawingOptions {
  /** Carries lines, zones and levels on past their first or last point. */
  extendLeft?: boolean;
  extendRight?: boolean;
  /** Fibonacci and Gann ratios. */
  levels?: Level[];
  /** Writes the price beside each Fibonacci level. */
  levelPrices?: boolean;
  /** The picture a sticker shows. */
  sticker?: string;
  /** Shape background. */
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
  /** The intervals this drawing shows on; absent means all of them. */
  visibility?: Visibility;
}

/** The look a tool gives to its next drawing. */
export interface ToolDefaults {
  style: DrawingStyle;
  textStyle: TextStyle;
  options: DrawingOptions;
}

/** Each tool remembers its own last used look, independently of the others. */
export type ToolStyles = Partial<Record<DrawingType, ToolDefaults>>;

export interface DrawingMeta {
  label: string;
  /** Clicks that place the tool; for paths and brushes, the fewest points. */
  clicks: number;
  group: string;
  /** `path` takes clicks until it is finished; `free` follows a held pointer. */
  mode?: 'path' | 'free';
}

export const DRAWING_META: Record<DrawingType, DrawingMeta> = {
  trend: { label: 'Trend line', clicks: 2, group: 'Lines' },
  ray: { label: 'Ray', clicks: 2, group: 'Lines' },
  info: { label: 'Info line', clicks: 2, group: 'Lines' },
  extended: { label: 'Extended line', clicks: 2, group: 'Lines' },
  angle: { label: 'Trend angle', clicks: 2, group: 'Lines' },
  hline: { label: 'Horizontal line', clicks: 1, group: 'Lines' },
  hray: { label: 'Horizontal ray', clicks: 1, group: 'Lines' },
  vline: { label: 'Vertical line', clicks: 1, group: 'Lines' },
  cross: { label: 'Cross line', clicks: 1, group: 'Lines' },
  arrow: { label: 'Arrow', clicks: 2, group: 'Lines' },
  channel: { label: 'Parallel channel', clicks: 3, group: 'Channels' },
  fib: { label: 'Fibonacci retracement', clicks: 2, group: 'Fibonacci' },
  fibext: { label: 'Trend-based Fib extension', clicks: 3, group: 'Fibonacci' },
  fibchannel: { label: 'Fib channel', clicks: 3, group: 'Fibonacci' },
  fibtime: { label: 'Fib time zone', clicks: 2, group: 'Fibonacci' },
  gannfan: { label: 'Gann fan', clicks: 2, group: 'Gann' },
  xabcd: { label: 'XABCD pattern', clicks: 5, group: 'Patterns' },
  abcd: { label: 'ABCD pattern', clicks: 4, group: 'Patterns' },
  headshoulders: { label: 'Head and shoulders', clicks: 7, group: 'Patterns' },
  elliott: { label: 'Elliott impulse wave (12345)', clicks: 6, group: 'Elliott waves' },
  correction: { label: 'Elliott correction wave (ABC)', clicks: 4, group: 'Elliott waves' },
  long: { label: 'Long position', clicks: 1, group: 'Position' },
  short: { label: 'Short position', clicks: 1, group: 'Position' },
  measure: { label: 'Price and date range', clicks: 2, group: 'Measure' },
  pricerange: { label: 'Price range', clicks: 2, group: 'Measure' },
  daterange: { label: 'Date range', clicks: 2, group: 'Measure' },
  brush: { label: 'Brush', clicks: 2, group: 'Brushes', mode: 'free' },
  highlighter: { label: 'Highlighter', clicks: 2, group: 'Brushes', mode: 'free' },
  rect: { label: 'Rectangle', clicks: 2, group: 'Shapes' },
  circle: { label: 'Circle', clicks: 2, group: 'Shapes' },
  ellipse: { label: 'Ellipse', clicks: 2, group: 'Shapes' },
  triangle: { label: 'Triangle', clicks: 3, group: 'Shapes' },
  path: { label: 'Path', clicks: 2, group: 'Shapes', mode: 'path' },
  text: { label: 'Text', clicks: 1, group: 'Annotation' },
  callout: { label: 'Callout', clicks: 2, group: 'Annotation' },
  pricelabel: { label: 'Price label', clicks: 1, group: 'Annotation' },
  arrowup: { label: 'Arrow mark up', clicks: 1, group: 'Annotation' },
  arrowdown: { label: 'Arrow mark down', clicks: 1, group: 'Annotation' },
  flag: { label: 'Flag mark', clicks: 1, group: 'Annotation' },
  sticker: { label: 'Icon sticker', clicks: 1, group: 'Icons' },
};

export const DRAWING_TYPES = Object.keys(DRAWING_META) as DrawingType[];

/** Points beyond this are never kept for a path or brush stroke. */
export const MAX_FREE_POINTS = 600;

/** Letters written at the turning points of pattern tools. */
export const PATTERN_LABELS: Partial<Record<DrawingType, string[]>> = {
  xabcd: ['X', 'A', 'B', 'C', 'D'],
  abcd: ['A', 'B', 'C', 'D'],
  headshoulders: ['', 'Left shoulder', '', 'Head', '', 'Right shoulder', ''],
  elliott: ['(0)', '(1)', '(2)', '(3)', '(4)', '(5)'],
  correction: ['(0)', '(A)', '(B)', '(C)'],
};

export const STICKERS = [
  '🚀', '🔥', '🎯', '💰', '💎', '⚡', '⭐', '✅', '❌', '⚠️', '❓', '💡',
  '📈', '📉', '🐂', '🐻', '🛑', '👀', '👍', '👎', '🏁', '🔔', '⏳', '🧠',
];

export type CursorMode = 'cross' | 'arrow' | 'eraser';
export const CURSOR_MODES: CursorMode[] = ['cross', 'arrow', 'eraser'];

/** A starred entry of the drawing toolbar: a tool, or one of the pointers. */
export type FavoriteTool = DrawingType | `cursor:${CursorMode}`;

export const CURSOR_LABELS: Record<CursorMode, string> = { cross: 'Crosshair', arrow: 'Arrow pointer', eraser: 'Eraser' };

export const isFavoriteTool = (value: unknown): value is FavoriteTool =>
  CURSOR_MODES.some((mode) => value === `cursor:${mode}`) || DRAWING_TYPES.includes(value as DrawingType);

/** Alt plus this letter picks the tool. */
export const TOOL_SHORTCUTS: Partial<Record<DrawingType, string>> = {
  trend: 'T', hline: 'H', hray: 'J', vline: 'V', cross: 'C', fib: 'F', rect: 'R', brush: 'B',
};

const TEXT_CAPABLE: ReadonlySet<DrawingType> = new Set([
  'trend', 'ray', 'info', 'extended', 'angle', 'hline', 'hray', 'vline', 'cross', 'arrow', 'channel', 'rect', 'fib',
  'circle', 'ellipse', 'triangle', 'text', 'callout', 'pricelabel', 'arrowup', 'arrowdown', 'flag',
]);
const EXTENDABLE: ReadonlySet<DrawingType> = new Set(['trend', 'info', 'angle', 'channel', 'rect', 'fib', 'fibext', 'fibchannel']);
const FILLABLE: ReadonlySet<DrawingType> = new Set([
  'rect', 'channel', 'circle', 'ellipse', 'triangle', 'fib', 'fibext', 'fibchannel', 'xabcd', 'headshoulders',
]);
const LEVELLED: ReadonlySet<DrawingType> = new Set(['fib', 'fibext', 'fibchannel', 'fibtime', 'gannfan']);
const PLAIN: ReadonlySet<DrawingType> = new Set([
  'long', 'short', 'measure', 'text', 'sticker', 'pricelabel', 'arrowup', 'arrowdown', 'flag',
]);

export const supportsText = (type: DrawingType) => TEXT_CAPABLE.has(type);
export const supportsExtend = (type: DrawingType) => EXTENDABLE.has(type);
export const supportsFill = (type: DrawingType) => FILLABLE.has(type);
export const supportsLevels = (type: DrawingType) => LEVELLED.has(type);
export const supportsMiddleLine = (type: DrawingType) => type === 'rect' || type === 'channel';
/** Whether line width and dash style change how the drawing looks. */
export const supportsLineStyle = (type: DrawingType) => !PLAIN.has(type);
export const isPosition = (type: DrawingType): type is 'long' | 'short' => type === 'long' || type === 'short';

const LEVEL_COLORS: Record<number, string> = {
  0: '#8a8f99', 0.236: '#f05261', 0.382: '#f59f2d', 0.5: '#e8c547', 0.618: '#22ab94', 0.705: '#26c6da',
  0.786: '#4c8dff', 1: '#8a8f99', 1.272: '#a472f0', 1.618: '#ec5fa8', 2.618: '#f05261', 3.618: '#a472f0', 4.236: '#ec5fa8',
};
const levels = (on: number[], off: number[] = []): Level[] =>
  [...on.map((value) => ({ value, on: true })), ...off.map((value) => ({ value, on: false }))]
    .map((l) => ({ ...l, color: LEVEL_COLORS[Math.abs(l.value)] ?? '#4c8dff' }))
    .sort((a, b) => a.value - b.value);

export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.705, 0.786, 1, 1.272, 1.618];

/** Factory ratios of each Fibonacci and Gann tool. */
export function factoryLevels(type: DrawingType): Level[] {
  switch (type) {
    case 'fib': return levels(FIB_LEVELS, [-0.618, -0.272, 2.618, 3.618, 4.236]);
    case 'fibext': return levels([0, 0.382, 0.618, 1, 1.272, 1.618, 2.618], [0.236, 0.5, 0.786, 3.618, 4.236]);
    case 'fibchannel': return levels([0, 0.382, 0.5, 0.618, 1, 1.618], [0.236, 0.786, 1.272, 2.618]);
    case 'fibtime': return levels([0, 1, 2, 3, 5, 8, 13, 21, 34], [55, 89]);
    case 'gannfan': return levels([0.125, 0.25, 0.333, 0.5, 1, 2, 3, 4, 8]);
    default: return [];
  }
}

const MAX_LEVELS = 40;
const isLevel = (l: unknown): l is Level => {
  const level = l as Level;
  return Boolean(level) && Number.isFinite(level.value) && typeof level.color === 'string' && typeof level.on === 'boolean';
};

export const TEXT_SIZES = [10, 11, 12, 14, 16, 18, 20, 24, 28, 32];
export const MAX_TEXT = 500;

export const DEFAULT_STYLE: DrawingStyle = { color: '#4c8dff', width: 2, dash: 'solid' };

const BASE_TEXT: TextStyle = { color: '', size: 12, bold: false, italic: false, h: 'center', v: 'top' };

/** Factory look of a tool, before the user changes anything. */
export function factoryDefaults(type: DrawingType): ToolDefaults {
  const defaults: ToolDefaults = { style: { ...DEFAULT_STYLE }, textStyle: { ...BASE_TEXT }, options: {} };
  const zone = (fillOpacity: number): DrawingOptions => ({ fill: true, fillOpacity });
  switch (type) {
    case 'rect':
      defaults.style = { color: '#a472f0', width: 1, dash: 'solid' };
      defaults.textStyle.v = 'middle';
      defaults.options = { ...zone(0.12), middleLine: false, middleLineDash: 'dashed', extendLeft: false, extendRight: false };
      break;
    case 'circle':
    case 'ellipse':
    case 'triangle':
      defaults.style = { color: type === 'triangle' ? '#22ab94' : '#f59f2d', width: 1, dash: 'solid' };
      defaults.textStyle.v = 'middle';
      defaults.options = zone(0.12);
      break;
    case 'channel':
      defaults.options = { ...zone(0.08), middleLine: false, middleLineDash: 'dashed', extendLeft: false, extendRight: false };
      break;
    case 'trend':
    case 'info':
    case 'angle':
      defaults.options = { extendLeft: false, extendRight: false };
      break;
    case 'hline':
    case 'hray':
    case 'cross':
      defaults.textStyle.h = 'right';
      break;
    case 'fib':
    case 'fibext':
    case 'fibchannel':
      defaults.style = { color: '#8a8f99', width: 1, dash: type === 'fibchannel' ? 'solid' : 'dashed' };
      defaults.options = { ...zone(0.07), extendLeft: false, extendRight: false, levelPrices: true, levels: factoryLevels(type) };
      break;
    case 'fibtime':
    case 'gannfan':
      defaults.style = { color: '#8a8f99', width: 1, dash: 'solid' };
      defaults.options = { levels: factoryLevels(type) };
      break;
    case 'xabcd':
    case 'headshoulders':
      defaults.style = { color: '#a472f0', width: 2, dash: 'solid' };
      defaults.options = zone(0.12);
      break;
    case 'abcd':
      defaults.style = { color: '#22ab94', width: 2, dash: 'solid' };
      break;
    case 'long':
    case 'short':
      defaults.options = { targetColor: '#22ab94', stopColor: '#f05261', alwaysShowStats: false, accountSize: 10_000, riskPercent: 1 };
      break;
    case 'brush':
      defaults.style = { color: '#4c8dff', width: 2, dash: 'solid' };
      break;
    case 'highlighter':
      defaults.style = { color: '#e8c547', width: 3, dash: 'solid' };
      break;
    case 'text':
      defaults.textStyle = { ...BASE_TEXT, size: 14, h: 'left', v: 'middle' };
      break;
    case 'callout':
      defaults.style = { color: '#4c8dff', width: 1, dash: 'solid' };
      defaults.textStyle = { ...BASE_TEXT, color: '#ffffff', size: 13, h: 'center', v: 'middle' };
      break;
    case 'pricelabel':
      defaults.textStyle = { ...BASE_TEXT, color: '#ffffff', h: 'center', v: 'middle' };
      break;
    case 'arrowup':
      defaults.style = { color: '#22ab94', width: 2, dash: 'solid' };
      defaults.textStyle.v = 'bottom';
      break;
    case 'arrowdown':
      defaults.style = { color: '#f05261', width: 2, dash: 'solid' };
      break;
    case 'flag':
      defaults.style = { color: '#e0a340', width: 2, dash: 'solid' };
      break;
    case 'sticker':
      defaults.textStyle = { ...BASE_TEXT, size: 28 };
      defaults.options = { sticker: STICKERS[0] };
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
  const options = { ...base.options, ...drawing.options };
  const own = options.levels;
  // Saved ratios are only used when every one of them is well formed.
  if (own !== undefined && !(Array.isArray(own) && own.length <= MAX_LEVELS && own.every(isLevel))) {
    options.levels = base.options.levels;
  }
  return { style: drawing.style, textStyle: { ...base.textStyle, ...drawing.textStyle }, options };
}

export function createDrawing(type: DrawingType, clicks: Anchor[], defaults: ToolDefaults = factoryDefaults(type)): Drawing {
  const meta = DRAWING_META[type];
  let points = clicks.slice(0, meta.mode ? MAX_FREE_POINTS : meta.clicks);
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
    ...(type === 'text' ? { text: 'Text' } : type === 'callout' ? { text: 'Callout' } : {}),
  };
}

/** Shapes spanned by two opposite corners, resized from any corner or side. */
export const isBox = (type: DrawingType) =>
  type === 'rect' || type === 'measure' || type === 'ellipse' || type === 'pricerange' || type === 'daterange';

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
  if (drawing.type === 'circle' && index === 0 && points.length > 1) {
    // Dragging the centre carries the whole circle.
    const edge = points[1];
    points[1] = { time: edge.time + to.time - points[0].time, price: edge.price + to.price - points[0].price };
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
  /** Bar on which price reached the entry; null while it never has. */
  filled: number | null;
  /** Bars exist beyond the right edge, so nothing more can happen inside the tool. */
  ended: boolean;
}

/**
 * What the loaded bars say happened to a position between its left and right
 * edge. The trade starts only when price reaches the entry: a bar trading
 * through it, or a gap across it. A bar touching both levels counts as the
 * stop, since the order inside a bar is unknown. On the entry bar the target
 * counts only when it must have come after the entry.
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
  const newest = candles[candles.length - 1];
  const ended = Boolean(newest) && newest.time > stop.time;
  let filled: number | null = null;
  let last: Candle | null = null;
  const result = (state: PositionOutcome['state'], time: number, price: number): PositionOutcome => ({
    state, time, price, move: (price - entry.price) * (long ? 1 : -1), filled, ended,
  });
  for (let i = low; i < candles.length && candles[i].time <= stop.time; i += 1) {
    const bar = candles[i];
    let targetCounts = true;
    if (filled === null) {
      const traded = bar.low <= entry.price && bar.high >= entry.price;
      const gapped = !traded && i > low && (candles[i - 1].close - entry.price) * (bar.open - entry.price) < 0;
      if (!traded && !gapped) continue;
      filled = bar.time;
      // Price that opened beyond the target side of the entry may have been there first.
      targetCounts = gapped ||
        (long ? bar.open <= entry.price || bar.close >= target.price : bar.open >= entry.price || bar.close <= target.price);
    }
    if (long ? bar.low <= stop.price : bar.high >= stop.price) return result('stop', bar.time, stop.price);
    if (targetCounts && (long ? bar.high >= target.price : bar.low <= target.price)) return result('target', bar.time, target.price);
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
      Array.isArray(d.points) && d.points.length > 0 && d.points.length <= 2000 &&
      d.points.every((p) => p && finite(p.time) && finite(p.price)) &&
      d.style && typeof d.style.color === 'string' &&
      (!isPosition(d.type) || d.points.length === 3) &&
      (d.text === undefined || typeof d.text === 'string') &&
      (d.textStyle === undefined || typeof d.textStyle === 'object') &&
      (d.options === undefined || typeof d.options === 'object') &&
      (d.visibility === undefined || (typeof d.visibility === 'object' && d.visibility !== null)),
  );
}

/** A saved look that can be applied to other drawings of the same tool. */
export interface DrawingTemplate extends ToolDefaults {
  id: string;
  name: string;
  type: DrawingType;
  /** The words written on the drawing; absent when it had none (and in older saves). */
  text?: string;
}

export const MAX_TEMPLATES = 40;

export function isTemplate(value: unknown): value is DrawingTemplate {
  const t = value as DrawingTemplate;
  return Boolean(
    t && typeof t.id === 'string' && typeof t.name === 'string' && t.type in DRAWING_META &&
      t.style && typeof t.style.color === 'string' && typeof t.textStyle === 'object' && typeof t.options === 'object' &&
      (t.text === undefined || typeof t.text === 'string'),
  );
}
