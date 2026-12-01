import { timeToIndex } from '@/lib/drawings/geometry';
import type { Drawing, DrawingType } from '@/lib/drawings/model';
import { getIndicator, sanitizeParams } from '@/lib/indicators/registry';
import { nextBarTime, timeframeSeconds, type Timeframe } from '@/lib/market/timeframes';
import type { Candle } from '@/lib/market/types';
import type { Alert, CompareOp } from './model';

const ALERT_LINES: ReadonlySet<DrawingType> = new Set(['trend', 'ray', 'info', 'extended', 'angle', 'hline', 'hray', 'cross']);

/** Whether an alert can watch price against this kind of drawing. */
export const supportsDrawingAlert = (type: DrawingType) => ALERT_LINES.has(type);

export interface AlertInput {
  candles: Candle[];
  tf: Timeframe;
  /** Milliseconds. */
  now: number;
  forexDay: boolean;
  drawing?: Drawing;
  /** Per bar results of the script condition, aligned with `candles`. */
  triggered?: boolean[];
}

/** What was seen last time, for detecting crossings between updates. */
export interface Observation {
  bar: number;
  value: number;
  reference: number;
  high: number;
  low: number;
}

export interface Evaluation {
  fired: { bar: number; price: number } | null;
  seen?: Observation;
}

/**
 * Price of a line drawing at a bar position. Lines are straight on screen, which
 * is straight against bar position; on a log price scale they differ slightly.
 */
export function lineValueAt(drawing: Drawing, candles: Candle[], tf: Timeframe, index: number): number {
  const [a, b] = drawing.points;
  // A cross line is watched along its horizontal arm.
  if (drawing.type === 'hline' || drawing.type === 'cross') return a.price;
  if (drawing.type === 'hray') return index >= timeToIndex(candles, a.time, timeframeSeconds(tf)) ? a.price : NaN;
  if (!b) return NaN;
  const step = timeframeSeconds(tf);
  let from = { i: timeToIndex(candles, a.time, step), price: a.price };
  let to = { i: timeToIndex(candles, b.time, step), price: b.price };
  if (from.i === to.i) return NaN;
  // A ray continues beyond its second point, in the direction it was drawn.
  if (drawing.type === 'ray' && (to.i > from.i ? index < from.i : index > from.i)) return NaN;
  if (to.i < from.i) [from, to] = [to, from];
  // The others end at their points unless they were set to carry on past one.
  if (drawing.type !== 'ray' && drawing.type !== 'extended') {
    if (index < from.i && !drawing.options?.extendLeft) return NaN;
    if (index > to.i && !drawing.options?.extendRight) return NaN;
  }
  return from.price + ((to.price - from.price) * (index - from.i)) / (to.i - from.i);
}

interface Sample {
  value: number;
  reference: number;
  high: number;
  low: number;
}

/** Builds a function giving the compared values at any bar. */
function sampler(alert: Alert, input: AlertInput): ((i: number) => Sample) | null {
  const { candles, tf } = input;
  const c = alert.condition;
  const flat = (value: number, reference: number): Sample => ({ value, reference, high: value, low: value });
  switch (c.kind) {
    case 'price':
      return (i) => ({ value: candles[i].close, reference: c.value, high: candles[i].high, low: candles[i].low });
    case 'drawing': {
      const drawing = input.drawing;
      if (!drawing) return null;
      return (i) => ({
        value: candles[i].close, reference: lineValueAt(drawing, candles, tf, i),
        high: candles[i].high, low: candles[i].low,
      });
    }
    case 'indicator': {
      const def = getIndicator(c.indicator);
      if (!def) return null;
      const output = def.compute(candles, sanitizeParams(def, c.params), { forexDay: input.forexDay });
      const series = output.plots[c.plot];
      return series ? (i) => flat(series[i] ?? NaN, c.value) : null;
    }
    case 'percent': {
      const bars = Math.max(1, Math.round(c.bars));
      return (i) => {
        const before = candles[i - bars]?.close;
        const change = before ? ((candles[i].close - before) / before) * 100 : NaN;
        const value = c.direction === 'either' ? Math.abs(change) : c.direction === 'down' ? -change : change;
        return flat(value, c.percent);
      };
    }
    case 'script':
      return (i) => flat(input.triggered?.[i] ? 1 : 0, 0.5);
  }
}

function matches(op: CompareOp, now: Sample, before: Sample | null, sameBar: boolean): boolean {
  if (![now.value, now.reference].every(Number.isFinite)) return false;
  if (op === 'above') return now.value > now.reference;
  if (op === 'below') return now.value < now.reference;
  if (!before || !Number.isFinite(before.value) || !Number.isFinite(before.reference)) return false;
  const wasAbove = before.value - before.reference;
  const is = now.value - now.reference;
  // Within a bar, a new high or low reaching the level counts even if price came back.
  const priorHigh = sameBar ? before.high : before.value;
  const priorLow = sameBar ? before.low : before.value;
  const up = (wasAbove <= 0 && is > 0) || (priorHigh <= before.reference && now.high > now.reference);
  const down = (wasAbove >= 0 && is < 0) || (priorLow >= before.reference && now.low < now.reference);
  return op === 'cross_up' ? up : op === 'cross_down' ? down : up || down;
}

/** Decides whether an alert fires on this data. Has no side effects. */
export function evaluateAlert(alert: Alert, input: AlertInput, seen?: Observation): Evaluation {
  const { candles, tf, now } = input;
  if (alert.status !== 'active' || !candles.length) return { fired: null, seen };
  if (alert.expiresAt !== null && now >= alert.expiresAt) return { fired: null, seen };
  const sample = sampler(alert, input);
  if (!sample) return { fired: null, seen };

  const onClose = alert.frequency === 'once_per_close';
  let i = candles.length - 1;
  if (onClose) while (i >= 0 && nextBarTime(candles[i].time, tf) * 1000 > now) i -= 1;
  if (i < 0) return { fired: null, seen };
  const bar = candles[i].time;
  const current = sample(i);
  const observation: Observation = { bar, ...current };

  let before: Sample | null;
  let sameBar = false;
  if (onClose) {
    // Only a bar that closed after the alert was made, judged once.
    if (nextBarTime(bar, tf) * 1000 <= alert.createdAt || seen?.bar === bar) return { fired: null, seen: seen ?? observation };
    before = i > 0 ? sample(i - 1) : null;
  } else if (alert.condition.kind === 'script') {
    before = null;
  } else {
    // Older data than last time (a reload) is not a new movement.
    before = seen && seen.bar <= bar ? seen : null;
    sameBar = seen?.bar === bar;
  }

  const kind = alert.condition.kind;
  const op: CompareOp =
    kind === 'percent' ? 'above' : kind === 'script' ? 'above' : alert.condition.op;
  const hit = kind === 'percent' ? current.value >= current.reference : matches(op, current, before, sameBar);
  if (!hit) return { fired: null, seen: observation };

  const repeated =
    alert.frequency === 'every'
      ? alert.lastFiredAt !== null && now - alert.lastFiredAt < 60_000
      : alert.frequency !== 'once' && alert.lastFiredBar === bar;
  return { fired: repeated ? null : { bar, price: candles[i].close }, seen: observation };
}

/** Changes to store after an alert fires. */
export function afterFiring(alert: Alert, bar: number, now: number): Partial<Alert> {
  return { lastFiredAt: now, lastFiredBar: bar, ...(alert.frequency === 'once' ? { status: 'triggered' as const } : {}) };
}
