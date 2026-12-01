import type { Point } from '@/lib/drawings/geometry';
import type { Dash } from '@/lib/drawings/model';
import type { Candle } from '@/lib/market/types';
import { formatPrice } from '../format';

/** What a shape needs to know to place itself on the price pane. */
export interface Projection {
  width: number;
  height: number;
  precision: number;
  /** Price size of one pip; 0 for markets not quoted in pips. */
  pip: number;
  candles: Candle[];
  toPoint(anchor: { time: number; price: number }): Point;
  toY(price: number): number;
  /** Bars between two times, used by the measure tools. */
  bars(from: number, to: number): number;
}

export type Ctx = CanvasRenderingContext2D;

export const DASHES: Record<Dash, number[]> = { solid: [], dashed: [6, 4], dotted: [2, 3] };
export const FAMILY = '"IBM Plex Sans Variable", system-ui, sans-serif';
/** Pixels around a line that count as touching it. */
export const TOLERANCE = 6;

export function segment(ctx: Ctx, a: Point, b: Point) {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

/** Starts a path through the points without painting it. */
export function trace(ctx: Ctx, points: Point[], close = false) {
  ctx.beginPath();
  points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  if (close) ctx.closePath();
}

/** A small filled label centred on a position. */
export function tag(ctx: Ctx, text: string, x: number, y: number, background: string, color = '#ffffff', size = 11) {
  ctx.font = `${size}px ${FAMILY}`;
  const width = ctx.measureText(text).width + 10;
  ctx.fillStyle = background;
  ctx.beginPath();
  ctx.roundRect(x - width / 2, y - 8, width, 16, 3);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 0.5);
}

/** A filled triangle at `to`, pointing away from `from`. */
export function arrowHead(ctx: Ctx, from: Point, to: Point, size: number) {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  trace(ctx, [
    to,
    { x: to.x - size * Math.cos(angle - 0.45), y: to.y - size * Math.sin(angle - 0.45) },
    { x: to.x - size * Math.cos(angle + 0.45), y: to.y - size * Math.sin(angle + 0.45) },
  ], true);
  ctx.fill();
}

export const middle = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export const signed = (value: number, precision: number) =>
  `${value >= 0 ? '+' : '−'}${formatPrice(Math.abs(value), precision)}`;

export interface Bounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export function boundsOf(points: Point[]): Bounds {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

export const within = (at: Point, b: Bounds, pad = TOLERANCE) =>
  at.x >= b.left - pad && at.x <= b.right + pad && at.y >= b.top - pad && at.y <= b.bottom + pad;
