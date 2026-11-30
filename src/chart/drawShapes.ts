import { distanceToSegment, extend, type Point } from '@/lib/drawings/geometry';
import {
  appearance, BOX_HANDLES, FIB_LEVELS, isBox, isPosition, positionOutcome, riskReward,
  type Dash, type Drawing, type ToolDefaults,
} from '@/lib/drawings/model';
import { alignInRect, alignOnSegment, fitLabel, insideBox, wrapText, type TextBox } from '@/lib/drawings/text';
import type { Candle } from '@/lib/market/types';
import { formatCompact, formatCountdown, formatPrice } from './format';
import { withAlpha, type ChartColors } from './theme';

export interface Projection {
  width: number;
  height: number;
  precision: number;
  /** Price size of one pip; 0 for markets not quoted in pips. */
  pip: number;
  candles: Candle[];
  toPoint(anchor: { time: number; price: number }): Point;
  toY(price: number): number;
  /** Bars between two times, used by the measure tool. */
  bars(from: number, to: number): number;
}

type Ctx = CanvasRenderingContext2D;

const DASHES: Record<Dash, number[]> = { solid: [], dashed: [6, 4], dotted: [2, 3] };
const FIB_COLORS = ['#8a8f99', '#f05261', '#f59f2d', '#e8c547', '#22ab94', '#26c6da', '#4c8dff', '#8a8f99', '#a472f0', '#ec5fa8'];
const FAMILY = '"IBM Plex Sans Variable", system-ui, sans-serif';
/** Room kept clear for the price tag at the right end of a horizontal line. */
const HLINE_TAG = 84;
const MIN_POSITION_WIDTH = 24;

function segment(ctx: Ctx, a: Point, b: Point) {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

function tag(ctx: Ctx, text: string, x: number, y: number, background: string, color = '#ffffff', size = 11) {
  ctx.font = `${size}px ${FAMILY}`;
  const width = ctx.measureText(text).width + 10;
  ctx.fillStyle = background;
  ctx.fillRect(x - width / 2, y - 8, width, 16);
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 0.5);
}

interface Label {
  lines: string[];
  box: TextBox;
  size: number;
  font: string;
  color: string;
}

/** Measures a drawing's text and works out where it goes. */
function layoutText(ctx: Ctx, drawing: Drawing, look: ToolDefaults, p: Point[], view: Projection): Label | null {
  const content = drawing.text?.trim() ? drawing.text : '';
  if (!content || !p.length) return null;
  const { size, bold, italic, h, v, color } = look.textStyle;
  const font = `${italic ? 'italic ' : ''}${bold ? '700' : '400'} ${size}px ${FAMILY}`;
  ctx.font = font;
  const measure = (s: string) => ctx.measureText(s).width;
  const wrapAt = drawing.type === 'rect' && p[1] ? Math.max(40, Math.abs(p[1].x - p[0].x) - 12) : Infinity;
  const lines = wrapText(content, wrapAt, measure);
  const width = Math.max(...lines.map(measure));
  const height = lines.length * size * 1.25;
  const label = (box: TextBox): Label => ({ lines, box, size, font, color: color || look.style.color });

  switch (drawing.type) {
    case 'trend':
    case 'ray':
    case 'extended':
    case 'arrow':
      return p[1] ? label(alignOnSegment(p[0], p[1], width, height, h, v)) : null;
    case 'hline':
      return label(alignOnSegment({ x: 0, y: p[0].y }, { x: view.width, y: p[0].y }, width, height, h, v, { end: HLINE_TAG }));
    case 'vline': {
      // Read bottom to top: horizontal choice picks the side, vertical the position.
      const along = v === 'top' ? 'right' : v === 'bottom' ? 'left' : 'center';
      const side = h === 'left' ? 'top' : h === 'right' ? 'bottom' : 'middle';
      return label(alignOnSegment({ x: p[0].x, y: view.height }, { x: p[0].x, y: 0 }, width, height, along, side));
    }
    case 'channel': {
      if (!p[1]) return null;
      const lines2 = channelLines(p);
      const [first, second = lines2[0]] = lines2;
      const upper = first[0].y <= second[0].y ? first : second;
      const lower = upper === first ? second : first;
      if (v === 'top') return label(alignOnSegment(upper[0], upper[1], width, height, h, 'top'));
      if (v === 'bottom') return label(alignOnSegment(lower[0], lower[1], width, height, h, 'bottom'));
      return label(alignOnSegment(middle(first[0], second[0]), middle(first[1], second[1]), width, height, h, 'middle'));
    }
    case 'rect':
      return p[1] ? label(alignInRect(p[0], p[1], width, height, h, v)) : null;
    case 'fib': {
      if (!p[1]) return null;
      const box = alignInRect(p[0], p[1], width, height, h, v);
      if (v === 'top') box.cy = Math.min(p[0].y, p[1].y) - height / 2 - 18;
      if (v === 'bottom') box.cy = Math.max(p[0].y, p[1].y) + height / 2 + 4;
      return label(box);
    }
    case 'text': {
      const cx = h === 'left' ? p[0].x + width / 2 : h === 'right' ? p[0].x - width / 2 : p[0].x;
      const cy = v === 'top' ? p[0].y - height / 2 : v === 'bottom' ? p[0].y + height / 2 : p[0].y;
      return label({ cx, cy, width, height, angle: 0 });
    }
    default:
      return null;
  }
}

function paintText(ctx: Ctx, label: Label, align: 'left' | 'center' | 'right') {
  const { box, lines, size } = label;
  ctx.save();
  ctx.translate(box.cx, box.cy);
  ctx.rotate(box.angle);
  ctx.font = label.font;
  ctx.fillStyle = label.color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  const x = align === 'left' ? -box.width / 2 : align === 'right' ? box.width / 2 : 0;
  lines.forEach((line, i) => ctx.fillText(line, x, -box.height / 2 + size * 1.25 * (i + 0.5)));
  ctx.restore();
}

/** Stops following strokes from running through the text. */
function clipOutside(ctx: Ctx, box: TextBox, view: Projection) {
  ctx.beginPath();
  ctx.rect(-10, -10, view.width + 20, view.height + 20);
  const cos = Math.cos(box.angle);
  const sin = Math.sin(box.angle);
  const w = box.width / 2 + 4;
  const h = box.height / 2;
  const corners = [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => [box.cx + x * cos - y * sin, box.cy + x * sin + y * cos]);
  ctx.moveTo(corners[0][0], corners[0][1]);
  for (const [x, y] of corners.slice(1)) ctx.lineTo(x, y);
  ctx.closePath();
  ctx.clip('evenodd');
}

const middle = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

const positionRight = (p: Point[]) => Math.max(p[0].x + MIN_POSITION_WIDTH, p[1].x);

/** Drag handles. Single-axis lines get a centred handle; positions have four. */
export function handlePoints(drawing: Drawing, view: Projection): Point[] {
  const points = drawing.points.map((p) => view.toPoint(p));
  if (drawing.type === 'hline') return [{ x: view.width / 2, y: points[0].y }];
  if (drawing.type === 'vline') return [{ x: points[0].x, y: view.height / 2 }];
  if (isPosition(drawing.type)) {
    const [entry, stop, target] = points;
    return [entry, { x: entry.x, y: stop.y }, { x: entry.x, y: target.y }, { x: positionRight(points), y: entry.y }];
  }
  if (isBox(drawing.type) && points[1]) {
    const [a, b] = points;
    return BOX_HANDLES.map((handle) => ({
      x: handle.time === null ? (a.x + b.x) / 2 : points[handle.time].x,
      y: handle.price === null ? (a.y + b.y) / 2 : points[handle.price].y,
    }));
  }
  return points;
}

export function handleCursor(drawing: Drawing, index: number, view?: Projection | null): string {
  if (isBox(drawing.type)) {
    const handle = BOX_HANDLES[index];
    if (!handle) return 'pointer';
    if (handle.time === null) return 'ns-resize';
    if (handle.price === null) return 'ew-resize';
    if (!view) return 'pointer';
    // The diagonal arrow follows where the corner currently is on screen.
    const points = handlePoints(drawing, view);
    const other = points[index ^ 1];
    return (points[index].x - other.x) * (points[index].y - other.y) > 0 ? 'nwse-resize' : 'nesw-resize';
  }
  if (drawing.type === 'hline') return 'ns-resize';
  if (drawing.type === 'vline') return 'ew-resize';
  if (isPosition(drawing.type)) return index === 3 ? 'ew-resize' : index === 0 ? 'move' : 'ns-resize';
  return 'pointer';
}

/** The third channel point sets the offset of the parallel line. */
function channelLines(points: Point[]): Array<[Point, Point]> {
  const [a, b, c] = points;
  if (!c) return [[a, b]];
  const slope = b.x === a.x ? 0 : (b.y - a.y) / (b.x - a.x);
  const offset = c.y - (a.y + slope * (c.x - a.x));
  return [[a, b], [{ x: a.x, y: a.y + offset }, { x: b.x, y: b.y + offset }]];
}

const signed = (value: number, precision: number) => `${value >= 0 ? '+' : '−'}${formatPrice(Math.abs(value), precision)}`;

function drawPosition(ctx: Ctx, drawing: Drawing, look: ToolDefaults, p: Point[], view: Projection, colors: ChartColors, detailed: boolean) {
  const [entry, stop, target] = p;
  const [e, s, t] = drawing.points;
  const { targetColor = colors.up, stopColor = colors.down, accountSize = 0, riskPercent: riskOfAccount = 0 } = look.options;
  const left = entry.x;
  const w = positionRight(p) - left;
  const outcome = positionOutcome(drawing, view.candles);

  ctx.setLineDash([]);
  ctx.lineWidth = 1;
  ctx.fillStyle = withAlpha(stopColor, 0.16);
  ctx.fillRect(left, Math.min(entry.y, stop.y), w, Math.abs(stop.y - entry.y));
  ctx.fillStyle = withAlpha(targetColor, 0.16);
  ctx.fillRect(left, Math.min(entry.y, target.y), w, Math.abs(target.y - entry.y));

  // Shade the part of the move that has already happened.
  if (outcome.state !== 'pending') {
    const end = view.toPoint({ time: outcome.time, price: outcome.price });
    const endX = Math.min(left + w, Math.max(left, end.x));
    ctx.fillStyle = withAlpha(outcome.move >= 0 ? targetColor : stopColor, 0.18);
    ctx.fillRect(left, Math.min(entry.y, end.y), endX - left, Math.abs(end.y - entry.y));
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = colors.muted;
    segment(ctx, { x: left, y: entry.y }, { x: endX, y: end.y });
    ctx.setLineDash([]);
  }
  ctx.strokeStyle = colors.muted;
  segment(ctx, { x: left, y: entry.y }, { x: left + w, y: entry.y });

  if (!detailed) return;

  // Labels are trimmed to the tool's own width and drawn inside its zones.
  const rr = riskReward(drawing);
  const quantity = rr.risk ? (accountSize * (riskOfAccount / 100)) / rr.risk : 0;
  const pips = (distance: number) => (view.pip ? `${(distance / view.pip).toFixed(1)} pips` : formatPrice(distance, view.precision));
  ctx.font = `10px ${FAMILY}`;
  const measure = (text: string) => ctx.measureText(text).width + 12;
  const place = (candidates: string[], y: number, background: string, color = '#ffffff') => {
    const text = fitLabel(candidates, w, measure);
    if (text) tag(ctx, text, left + w / 2, y, background, color, 10);
  };
  const level = (name: string, price: number, distance: number, percent: number) => [
    `${name} ${formatPrice(price, view.precision)} · ${pips(distance)} · ${percent.toFixed(2)}%`,
    `${formatPrice(price, view.precision)} · ${pips(distance)}`,
    `${pips(distance)}`,
    `${percent.toFixed(2)}%`,
  ];
  /** Keeps a label within its zone, hugging the outer edge. */
  const inside = (edge: number) => (Math.abs(edge - entry.y) >= 18 ? edge + (edge < entry.y ? 9 : -9) : null);
  const targetY = inside(target.y);
  const stopY = inside(stop.y);
  if (targetY !== null) place(level('Target', t.price, rr.reward, rr.rewardPercent), targetY, withAlpha(targetColor, 0.92));
  if (stopY !== null) place(level('Stop', s.price, rr.risk, rr.riskPercent), stopY, withAlpha(stopColor, 0.92));

  const status = outcome.state === 'target' ? 'Target hit' : outcome.state === 'stop' ? 'Stopped' : outcome.state === 'open' ? 'Open' : null;
  const result = status ? `${status} ${signed(outcome.move, view.precision)}` : formatPrice(e.price, view.precision);
  const ratio = `R:R ${rr.ratio.toFixed(2)}`;
  // Sits in the stop zone's first row, next to the entry line.
  const down = stop.y > entry.y ? 1 : -1;
  if (Math.abs(stop.y - entry.y) >= 34) {
    place(
      [`${ratio} · Qty ${formatCompact(quantity)} · ${result}`, `${ratio} · ${result}`, ratio, rr.ratio.toFixed(2)],
      entry.y + down * 9, colors.border, colors.text,
    );
  }
}

/** Paints one drawing and returns the area its text occupies, for hit testing. */
export function drawShape(
  ctx: Ctx,
  drawing: Drawing,
  view: Projection,
  colors: ChartColors,
  selected: boolean,
  hovered = false,
): TextBox | null {
  if (!drawing.points.length) return null;
  const p = drawing.points.map((a) => view.toPoint(a));
  const look = appearance(drawing);
  const { color, width, dash } = look.style;
  const options = look.options;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(DASHES[dash]);

  const label = layoutText(ctx, drawing, look, p, view);
  /** Lines break around text written on top of them. */
  const stroke = (draw: () => void) => {
    if (!label || look.textStyle.v !== 'middle' || drawing.type === 'text') return draw();
    ctx.save();
    clipOutside(ctx, label.box, view);
    draw();
    ctx.restore();
  };
  const middleStroke = (a: Point, b: Point) => {
    ctx.save();
    ctx.strokeStyle = options.middleLineColor || color;
    ctx.lineWidth = 1;
    ctx.setLineDash(DASHES[options.middleLineDash ?? 'dashed']);
    stroke(() => segment(ctx, a, b));
    ctx.restore();
  };

  switch (drawing.type) {
    case 'hline':
      stroke(() => segment(ctx, { x: 0, y: p[0].y }, { x: view.width, y: p[0].y }));
      tag(ctx, formatPrice(drawing.points[0].price, view.precision), view.width - 40, p[0].y, color);
      break;
    case 'vline':
      stroke(() => segment(ctx, { x: p[0].x, y: 0 }, { x: p[0].x, y: view.height }));
      break;
    case 'trend':
    case 'ray':
    case 'extended':
    case 'arrow': {
      if (!p[1]) break;
      const [from, to] =
        drawing.type === 'trend' || drawing.type === 'arrow'
          ? [p[0], p[1]]
          : extend(p[0], p[1], view.width, view.height, drawing.type === 'extended');
      stroke(() => segment(ctx, from, to));
      if (drawing.type === 'arrow') {
        const angle = Math.atan2(to.y - from.y, to.x - from.x);
        const size = 9 + width * 2;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(to.x, to.y);
        ctx.lineTo(to.x - size * Math.cos(angle - 0.45), to.y - size * Math.sin(angle - 0.45));
        ctx.lineTo(to.x - size * Math.cos(angle + 0.45), to.y - size * Math.sin(angle + 0.45));
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case 'channel': {
      if (!p[1]) break;
      const lines = channelLines(p);
      if (lines[1] && options.fill) {
        ctx.fillStyle = withAlpha(options.fillColor || color, options.fillOpacity ?? 0.08);
        ctx.beginPath();
        ctx.moveTo(lines[0][0].x, lines[0][0].y);
        ctx.lineTo(lines[0][1].x, lines[0][1].y);
        ctx.lineTo(lines[1][1].x, lines[1][1].y);
        ctx.lineTo(lines[1][0].x, lines[1][0].y);
        ctx.closePath();
        ctx.fill();
      }
      stroke(() => { for (const [a, b] of lines) segment(ctx, a, b); });
      if (lines[1] && options.middleLine) middleStroke(middle(lines[0][0], lines[1][0]), middle(lines[0][1], lines[1][1]));
      break;
    }
    case 'rect': {
      if (!p[1]) break;
      if (options.fill) {
        ctx.fillStyle = withAlpha(options.fillColor || color, options.fillOpacity ?? 0.12);
        ctx.fillRect(p[0].x, p[0].y, p[1].x - p[0].x, p[1].y - p[0].y);
      }
      ctx.strokeRect(p[0].x, p[0].y, p[1].x - p[0].x, p[1].y - p[0].y);
      if (options.middleLine) {
        // Halfway in price, so it stays the true midpoint on a log scale.
        const y = view.toY((drawing.points[0].price + drawing.points[1].price) / 2);
        middleStroke({ x: p[0].x, y }, { x: p[1].x, y });
      }
      break;
    }
    case 'fib': {
      if (!p[1]) break;
      const [a, b] = drawing.points;
      const left = Math.min(p[0].x, p[1].x);
      const right = Math.max(p[0].x, p[1].x);
      let previous: number | null = null;
      ctx.setLineDash([]);
      FIB_LEVELS.forEach((level, i) => {
        // Level 0 sits at the second click, level 1 at the first.
        const price = b.price + (a.price - b.price) * level;
        const y = view.toY(price);
        if (previous !== null && level <= 1) {
          ctx.fillStyle = withAlpha(FIB_COLORS[i], 0.07);
          ctx.fillRect(left, Math.min(previous, y), right - left, Math.abs(y - previous));
        }
        previous = y;
        ctx.strokeStyle = FIB_COLORS[i];
        stroke(() => segment(ctx, { x: left, y }, { x: right, y }));
        ctx.font = `11px ${FAMILY}`;
        ctx.textBaseline = 'bottom';
        ctx.textAlign = 'left';
        ctx.fillStyle = FIB_COLORS[i];
        ctx.fillText(`${level}  (${formatPrice(price, view.precision)})`, left + 4, y - 2);
      });
      ctx.strokeStyle = withAlpha(color, 0.7);
      ctx.setLineDash(DASHES[dash]);
      segment(ctx, p[0], p[1]);
      break;
    }
    case 'long':
    case 'short':
      drawPosition(ctx, drawing, look, p, view, colors, selected || hovered || Boolean(options.alwaysShowStats));
      break;
    case 'measure': {
      if (!p[1]) break;
      const [a, b] = drawing.points;
      const delta = b.price - a.price;
      const tone = delta >= 0 ? colors.accent : colors.down;
      ctx.fillStyle = withAlpha(tone, 0.14);
      ctx.fillRect(p[0].x, p[0].y, p[1].x - p[0].x, p[1].y - p[0].y);
      ctx.strokeStyle = tone;
      ctx.lineWidth = 1;
      ctx.setLineDash([]);
      const midX = (p[0].x + p[1].x) / 2;
      const midY = (p[0].y + p[1].y) / 2;
      segment(ctx, { x: midX, y: p[0].y }, { x: midX, y: p[1].y });
      segment(ctx, { x: p[0].x, y: midY }, { x: p[1].x, y: midY });
      const percent = a.price ? (delta / a.price) * 100 : 0;
      const pips = view.pip ? `, ${(delta / view.pip).toFixed(1)} pips` : '';
      const text = `${signed(delta, view.precision)} (${percent.toFixed(2)}%${pips})  ·  ${view.bars(a.time, b.time)} bars, ${formatCountdown(Math.abs(b.time - a.time))}`;
      tag(ctx, text, midX, Math.max(p[0].y, p[1].y) + 14, tone);
      break;
    }
    case 'text':
      break;
  }

  ctx.setLineDash([]);
  if (label) {
    // Inside a shape the lines align with the box; along a line they are centred.
    const align = drawing.type === 'rect' || drawing.type === 'text' ? look.textStyle.h : 'center';
    paintText(ctx, label, align);
  }

  if (selected && !drawing.locked) {
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = colors.accent;
    ctx.fillStyle = colors.background;
    for (const [i, h] of handlePoints(drawing, view).entries()) {
      ctx.beginPath();
      // Corners are round; the handles in the middle of a box's sides are square.
      if (isBox(drawing.type) && i > 3) ctx.rect(h.x - 4, h.y - 4, 8, 8);
      else ctx.arc(h.x, h.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
  return label?.box ?? null;
}

const TOLERANCE = 6;

/**
 * Whether a point is within a filled rectangle. Checked only after every line, so
 * a large zone does not hide the drawings inside it.
 */
export function hitFill(drawing: Drawing, view: Projection, at: Point): boolean {
  if (drawing.type !== 'rect' || !appearance(drawing).options.fill) return false;
  const [a, b] = drawing.points.map((p) => view.toPoint(p));
  return Boolean(b) &&
    at.x >= Math.min(a.x, b.x) && at.x <= Math.max(a.x, b.x) &&
    at.y >= Math.min(a.y, b.y) && at.y <= Math.max(a.y, b.y);
}

export function hitShape(drawing: Drawing, view: Projection, at: Point, textBox?: TextBox | null): boolean {
  if (textBox && insideBox(at, textBox)) return true;
  const p = drawing.points.map((a) => view.toPoint(a));
  const near = (a: Point, b: Point) => distanceToSegment(at, a, b) <= TOLERANCE + drawing.style.width;
  const within = (a: Point, b: Point) =>
    at.x >= Math.min(a.x, b.x) - TOLERANCE && at.x <= Math.max(a.x, b.x) + TOLERANCE &&
    at.y >= Math.min(a.y, b.y) - TOLERANCE && at.y <= Math.max(a.y, b.y) + TOLERANCE;
  switch (drawing.type) {
    case 'hline': return Math.abs(at.y - p[0].y) <= TOLERANCE;
    case 'vline': return Math.abs(at.x - p[0].x) <= TOLERANCE;
    case 'trend':
    case 'arrow': return near(p[0], p[1]);
    case 'ray':
    case 'extended': return near(...extend(p[0], p[1], view.width, view.height, drawing.type === 'extended'));
    case 'channel': return channelLines(p).some(([a, b]) => near(a, b));
    case 'rect': {
      const [a, b] = p;
      if (drawing.options?.middleLine) {
        const y = view.toY((drawing.points[0].price + drawing.points[1].price) / 2);
        if (near({ x: a.x, y }, { x: b.x, y })) return true;
      }
      // The edges; a filled rectangle's inside is covered by hitFill.
      return near(a, { x: b.x, y: a.y }) || near({ x: b.x, y: a.y }, b) || near(b, { x: a.x, y: b.y }) || near({ x: a.x, y: b.y }, a);
    }
    case 'measure': return within(p[0], p[1]);
    case 'long':
    case 'short': return within({ x: p[0].x, y: p[1].y }, { x: positionRight(p), y: p[2].y });
    case 'fib':
      return FIB_LEVELS.some((level) => {
        const y = view.toY(drawing.points[1].price + (drawing.points[0].price - drawing.points[1].price) * level);
        return near({ x: p[0].x, y }, { x: p[1].x, y });
      });
    case 'text': {
      const size = appearance(drawing).textStyle.size;
      return within({ x: p[0].x, y: p[0].y - size / 2 }, { x: p[0].x + (drawing.text?.length ?? 1) * size * 0.6, y: p[0].y + size / 2 });
    }
  }
}
