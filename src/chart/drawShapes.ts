import { clipSegment, distanceToSegment, extend, extendSides, type Point } from '@/lib/drawings/geometry';
import {
  appearance, BOX_HANDLES, DRAWING_META, isBox, isPosition, type Drawing, type ToolDefaults,
} from '@/lib/drawings/model';
import { alignInRect, alignOnSegment, insideBox, keepInside, wrapText, type TextBox } from '@/lib/drawings/text';
import { formatCountdown } from './format';
import { drawAnnotation, markLabel } from './shapes/annotations';
import {
  arrowHead, boundsOf, DASHES, FAMILY, middle, segment, signed, TOLERANCE, trace, within, type Ctx, type Projection,
} from './shapes/common';
import { drawLevels, hitLevels, levelRows } from './shapes/fib';
import { drawPattern, hitPattern } from './shapes/patterns';
import { drawPosition, positionRight } from './shapes/position';
import { drawRange } from './shapes/ranges';
import { withAlpha, type ChartColors } from './theme';

export type { Projection } from './shapes/common';

/** Text inside these is wrapped to the shape and aligned with its box. */
const SHAPES: ReadonlySet<Drawing['type']> = new Set(['rect', 'circle', 'ellipse', 'triangle']);

type Segment = [Point, Point];

/** The third channel point sets the offset of the parallel line. */
function channelLines(drawing: Drawing, look: ToolDefaults, points: Point[], view: Projection): Segment[] {
  const [a, b, c] = points;
  if (!b) return [];
  const { extendLeft = false, extendRight = false } = look.options;
  const lines: Segment[] = [[a, b]];
  if (c) {
    const slope = b.x === a.x ? 0 : (b.y - a.y) / (b.x - a.x);
    const offset = c.y - (a.y + slope * (c.x - a.x));
    lines.push([{ x: a.x, y: a.y + offset }, { x: b.x, y: b.y + offset }]);
  }
  return lines.map(([from, to]) => extendSides(from, to, view.width, view.height, extendLeft, extendRight));
}

/** The ends of a two point line as drawn, including any part carried to an edge. */
function lineEnds(drawing: Drawing, look: ToolDefaults, p: Point[], view: Projection): Segment {
  if (drawing.type === 'ray') return extend(p[0], p[1], view.width, view.height, false);
  if (drawing.type === 'extended') return extend(p[0], p[1], view.width, view.height, true);
  const { extendLeft = false, extendRight = false } = look.options;
  return extendSides(p[0], p[1], view.width, view.height, extendLeft, extendRight);
}

const runsOn = (drawing: Drawing, look: ToolDefaults) =>
  drawing.type === 'ray' || drawing.type === 'extended' || Boolean(look.options.extendLeft || look.options.extendRight);

/**
 * The stretch of a line its text is aligned along. A line that carries on is
 * measured over what can be seen, so "right" sits beside the price scale.
 */
function textRun(drawing: Drawing, look: ToolDefaults, line: Segment, ends: Segment, view: Projection): Segment {
  return runsOn(drawing, look) ? (clipSegment(line[0], line[1], view.width, view.height) ?? ends) : ends;
}

/** A rectangle's edges on screen, past the pane edge on the sides it extends to. */
function rectBounds(look: ToolDefaults, p: Point[], view: Projection) {
  const box = boundsOf(p.slice(0, 2));
  if (look.options.extendLeft) box.left = Math.min(box.left, -10);
  if (look.options.extendRight) box.right = Math.max(box.right, view.width + 10);
  return box;
}

const radiusOf = (p: Point[]) => Math.hypot(p[1].x - p[0].x, p[1].y - p[0].y);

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
  const wrapAt = SHAPES.has(drawing.type) && p[1] ? Math.max(40, Math.abs(p[1].x - p[0].x) - 12) : Infinity;
  const lines = wrapText(content, wrapAt, measure);
  const width = Math.max(...lines.map(measure));
  const height = lines.length * size * 1.25;
  const label = (box: TextBox): Label => ({
    lines, box, size, font,
    color: color || look.style.color,
  });
  /** Text on a line that reaches the pane edge stays inside it. */
  const along = (run: Segment, horizontal = h, vertical = v) =>
    alignOnSegment(run[0], run[1], width, height, horizontal, vertical);
  const kept = (box: TextBox) => keepInside(box, view.width, view.height);

  switch (drawing.type) {
    case 'trend':
    case 'ray':
    case 'info':
    case 'extended':
    case 'angle':
    case 'arrow': {
      if (!p[1]) return null;
      const box = along(textRun(drawing, look, lineEnds(drawing, look, p, view), [p[0], p[1]], view));
      return label(runsOn(drawing, look) ? kept(box) : box);
    }
    case 'hline':
    case 'cross':
      return label(kept(along([{ x: 0, y: p[0].y }, { x: view.width, y: p[0].y }])));
    case 'hray': {
      // From its start, or the left edge once that has scrolled away.
      const from = Math.max(0, p[0].x);
      return label(along([{ x: from, y: p[0].y }, { x: Math.max(view.width, from + 1), y: p[0].y }]));
    }
    case 'vline': {
      // Read bottom to top: horizontal choice picks the side, vertical the position.
      const position = v === 'top' ? 'right' : v === 'bottom' ? 'left' : 'center';
      const side = h === 'left' ? 'top' : h === 'right' ? 'bottom' : 'middle';
      return label(along([{ x: p[0].x, y: view.height }, { x: p[0].x, y: 0 }], position, side));
    }
    case 'channel': {
      const drawn = channelLines(drawing, look, p, view);
      if (!drawn.length) return null;
      const run = (line: Segment) => textRun(drawing, look, line, line, view);
      const [first, second = first] = drawn;
      const upper = first[0].y <= second[0].y ? first : second;
      const lower = upper === first ? second : first;
      if (v === 'top') return label(along(run(upper), h, 'top'));
      if (v === 'bottom') return label(along(run(lower), h, 'bottom'));
      return label(along(run([middle(first[0], second[0]), middle(first[1], second[1])]), h, 'middle'));
    }
    case 'rect':
    case 'ellipse': {
      if (!p[1]) return null;
      const b = rectBounds(look, p, view);
      const clipped = drawing.type === 'rect' && runsOn(drawing, look);
      const left = clipped ? Math.max(0, b.left) : b.left;
      const right = clipped ? Math.min(view.width, b.right) : b.right;
      return label(alignInRect({ x: left, y: b.top }, { x: right, y: b.bottom }, width, height, h, v));
    }
    case 'circle': {
      if (!p[1]) return null;
      const r = radiusOf(p);
      return label(alignInRect({ x: p[0].x - r, y: p[0].y - r }, { x: p[0].x + r, y: p[0].y + r }, width, height, h, v));
    }
    case 'triangle': {
      if (!p[2]) return null;
      const centre = { x: (p[0].x + p[1].x + p[2].x) / 3, y: (p[0].y + p[1].y + p[2].y) / 3 };
      return label({ cx: centre.x, cy: centre.y, width, height, angle: 0 });
    }
    case 'fib': {
      if (!p[1]) return null;
      const rows = levelRows(drawing, look, p, view);
      const xs = rows.length ? rows.flatMap((r) => [r.from.x, r.to.x]) : [p[0].x, p[1].x];
      const ys = rows.length ? rows.map((r) => r.from.y) : [p[0].y, p[1].y];
      const clip = (x: number) => (runsOn(drawing, look) ? Math.max(0, Math.min(view.width, x)) : x);
      const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
      const box = alignInRect({ x: clip(Math.min(...xs)), y: top }, { x: clip(Math.max(...xs)), y: bottom }, width, height, h, v);
      if (v === 'top') box.cy = top - height / 2 - 18;
      if (v === 'bottom') box.cy = bottom + height / 2 + 4;
      return label(box);
    }
    case 'text': {
      const cx = h === 'left' ? p[0].x + width / 2 : h === 'right' ? p[0].x - width / 2 : p[0].x;
      const cy = v === 'top' ? p[0].y - height / 2 : v === 'bottom' ? p[0].y + height / 2 : p[0].y;
      return label({ cx, cy, width, height, angle: 0 });
    }
    case 'arrowup':
    case 'arrowdown':
    case 'flag': {
      const box = markLabel(drawing, p[0], width, height);
      return box && label(box);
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

/** Drag handles. Single-axis lines get a centred handle; positions have four. */
export function handlePoints(drawing: Drawing, view: Projection): Point[] {
  const points = drawing.points.map((p) => view.toPoint(p));
  if (drawing.type === 'hline') return [{ x: view.width / 2, y: points[0].y }];
  if (drawing.type === 'vline') return [{ x: points[0].x, y: view.height / 2 }];
  if (drawing.type === 'hray' || drawing.type === 'cross') return [points[0]];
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
  // A freehand stroke is moved as a whole; its ends only show it is selected.
  if (DRAWING_META[drawing.type].mode === 'free' || (drawing.type === 'path' && points.length > 40)) {
    return [points[0], points[points.length - 1]];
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
  if (drawing.type === 'hray' || drawing.type === 'cross' || DRAWING_META[drawing.type].mode === 'free') return 'move';
  if (isPosition(drawing.type)) return index === 3 ? 'ew-resize' : index === 0 ? 'move' : 'ns-resize';
  return 'pointer';
}

/** Degrees of a line on screen, measured anticlockwise from horizontal. */
export const screenAngle = (a: Point, b: Point) => (Math.atan2(a.y - b.y, b.x - a.x) * 180) / Math.PI;

/** The figures beside an info line: price move, bars, time and angle. */
function drawInfo(ctx: Ctx, drawing: Drawing, p: Point[], view: Projection, colors: ChartColors) {
  const [a, b] = drawing.points;
  const delta = b.price - a.price;
  const percent = a.price ? (delta / a.price) * 100 : 0;
  const pips = view.pip ? `, ${(delta / view.pip).toFixed(1)} pips` : '';
  const lines = [
    `${signed(delta, view.precision)} (${percent.toFixed(2)}%${pips})`,
    `${view.bars(a.time, b.time)} bars, ${formatCountdown(Math.abs(b.time - a.time))}`,
    `Angle ${screenAngle(p[0], p[1]).toFixed(1)}°`,
  ];
  ctx.font = `11px ${FAMILY}`;
  const width = Math.max(...lines.map((line) => ctx.measureText(line).width)) + 16;
  const height = lines.length * 16 + 8;
  // Beside the second point, flipping sides to stay on screen.
  const left = p[1].x + 12 + width > view.width ? p[1].x - width - 12 : p[1].x + 12;
  const top = Math.max(2, Math.min(p[1].y + 10, view.height - height - 2));
  ctx.setLineDash([]);
  ctx.fillStyle = withAlpha(colors.background, 0.92);
  ctx.strokeStyle = colors.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(left, top, width, height, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = colors.text;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  lines.forEach((line, i) => ctx.fillText(line, left + 8, top + 12 + i * 16));
}

/** The horizontal reference, arc and reading of a trend angle. */
function drawAngle(ctx: Ctx, p: Point[], color: string) {
  const [a, b] = p;
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const radius = Math.max(18, Math.min(48, length * 0.6));
  const degrees = screenAngle(a, b);
  ctx.save();
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 3]);
  segment(ctx, a, { x: a.x + Math.max(radius + 14, Math.min(120, Math.abs(b.x - a.x))), y: a.y });
  ctx.beginPath();
  // Canvas angles run clockwise, so a rising line sweeps back from zero.
  ctx.arc(a.x, a.y, radius, 0, (-degrees * Math.PI) / 180, degrees > 0);
  ctx.stroke();
  ctx.font = `11px ${FAMILY}`;
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${degrees.toFixed(1)}°`, a.x + radius + 6, a.y + (degrees > 0 ? -10 : 10));
  ctx.restore();
}

/** A smooth freehand stroke through the midpoints of its samples. */
function strokeFreehand(ctx: Ctx, p: Point[]) {
  ctx.beginPath();
  ctx.moveTo(p[0].x, p[0].y);
  for (let i = 1; i < p.length - 1; i += 1) {
    const next = middle(p[i], p[i + 1]);
    ctx.quadraticCurveTo(p[i].x, p[i].y, next.x, next.y);
  }
  const last = p[p.length - 1];
  ctx.lineTo(last.x, last.y);
  ctx.stroke();
}

const highlighterWidth = (drawing: Drawing) => drawing.style.width * 6;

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
  ctx.lineJoin = 'round';
  ctx.setLineDash(DASHES[dash]);

  const label = layoutText(ctx, drawing, look, p, view);
  let bubble: TextBox | null = null;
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
  const fill = (opacity: number) => {
    if (!options.fill) return;
    ctx.fillStyle = withAlpha(options.fillColor || color, options.fillOpacity ?? opacity);
    ctx.fill();
  };

  switch (drawing.type) {
    case 'hline':
      stroke(() => segment(ctx, { x: 0, y: p[0].y }, { x: view.width, y: p[0].y }));
      break;
    case 'vline':
      stroke(() => segment(ctx, { x: p[0].x, y: 0 }, { x: p[0].x, y: view.height }));
      break;
    case 'hray':
      if (p[0].x < view.width) stroke(() => segment(ctx, p[0], { x: view.width, y: p[0].y }));
      break;
    case 'cross':
      stroke(() => segment(ctx, { x: 0, y: p[0].y }, { x: view.width, y: p[0].y }));
      stroke(() => segment(ctx, { x: p[0].x, y: 0 }, { x: p[0].x, y: view.height }));
      break;
    case 'trend':
    case 'ray':
    case 'info':
    case 'extended':
    case 'angle':
    case 'arrow': {
      if (!p[1]) break;
      const [from, to] = lineEnds(drawing, look, p, view);
      stroke(() => segment(ctx, from, to));
      if (drawing.type === 'info') drawInfo(ctx, drawing, p, view, colors);
      if (drawing.type === 'angle') drawAngle(ctx, p, color);
      if (drawing.type === 'arrow') {
        ctx.setLineDash([]);
        arrowHead(ctx, from, to, 9 + width * 2);
      }
      break;
    }
    case 'channel': {
      const lines = channelLines(drawing, look, p, view);
      if (lines[1]) {
        trace(ctx, [lines[0][0], lines[0][1], lines[1][1], lines[1][0]], true);
        fill(0.08);
      }
      stroke(() => { for (const [a, b] of lines) segment(ctx, a, b); });
      if (lines[1] && options.middleLine) middleStroke(middle(lines[0][0], lines[1][0]), middle(lines[0][1], lines[1][1]));
      break;
    }
    case 'rect': {
      if (!p[1]) break;
      const b = rectBounds(look, p, view);
      ctx.beginPath();
      ctx.rect(b.left, b.top, b.right - b.left, b.bottom - b.top);
      fill(0.12);
      ctx.stroke();
      if (options.middleLine) {
        // Halfway in price, so it stays the true midpoint on a log scale.
        const y = view.toY((drawing.points[0].price + drawing.points[1].price) / 2);
        middleStroke({ x: b.left, y }, { x: b.right, y });
      }
      break;
    }
    case 'circle':
    case 'ellipse': {
      if (!p[1]) break;
      ctx.beginPath();
      if (drawing.type === 'circle') ctx.arc(p[0].x, p[0].y, radiusOf(p), 0, Math.PI * 2);
      else {
        ctx.ellipse((p[0].x + p[1].x) / 2, (p[0].y + p[1].y) / 2,
          Math.abs(p[1].x - p[0].x) / 2, Math.abs(p[1].y - p[0].y) / 2, 0, 0, Math.PI * 2);
      }
      fill(0.12);
      ctx.stroke();
      break;
    }
    case 'triangle':
      trace(ctx, p, p.length > 2);
      if (p.length > 2) fill(0.12);
      ctx.stroke();
      break;
    case 'path':
      trace(ctx, p);
      ctx.stroke();
      if (p.length > 1) {
        ctx.setLineDash([]);
        arrowHead(ctx, p[p.length - 2], p[p.length - 1], 8 + width * 2);
      }
      break;
    case 'brush':
      ctx.lineCap = 'round';
      strokeFreehand(ctx, p);
      break;
    case 'highlighter':
      ctx.lineCap = 'round';
      ctx.setLineDash([]);
      ctx.lineWidth = highlighterWidth(drawing);
      ctx.strokeStyle = withAlpha(color, 0.35);
      strokeFreehand(ctx, p);
      break;
    case 'fib':
    case 'fibext':
    case 'fibchannel':
    case 'fibtime':
    case 'gannfan':
      if (!p[1]) break;
      // An extension still waiting for its third point shows the move so far.
      if (drawing.type === 'fibext' && !p[2]) segment(ctx, p[0], p[1]);
      else if (drawing.type === 'fibchannel' && !p[2]) segment(ctx, p[0], p[1]);
      else drawLevels(ctx, drawing, look, p, view, stroke);
      break;
    case 'xabcd':
    case 'abcd':
    case 'headshoulders':
    case 'elliott':
    case 'correction':
      drawPattern(ctx, drawing, look, p, colors);
      break;
    case 'long':
    case 'short':
      drawPosition(ctx, drawing, look, p, view, colors, selected || hovered || Boolean(options.alwaysShowStats));
      break;
    case 'measure':
    case 'pricerange':
    case 'daterange':
      drawRange(ctx, drawing, look, p, view, colors);
      break;
    case 'callout':
    case 'pricelabel':
    case 'arrowup':
    case 'arrowdown':
    case 'flag':
    case 'sticker':
      bubble = drawAnnotation(ctx, drawing, look, p, view);
      break;
    case 'text':
      break;
  }

  ctx.setLineDash([]);
  if (label) {
    // Inside a shape the lines align with the box; along a line they are centred.
    const aligned = SHAPES.has(drawing.type) || drawing.type === 'text';
    paintText(ctx, label, aligned ? look.textStyle.h : 'center');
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
  // Bubbles and markers are picked up by their own area, which outranks a label.
  if (bubble && label) return unionBox(bubble, label.box);
  return bubble ?? label?.box ?? null;
}

/** One level box around two level or rotated boxes. */
function unionBox(a: TextBox, b: TextBox): TextBox {
  const left = Math.min(a.cx - a.width / 2, b.cx - b.width / 2);
  const right = Math.max(a.cx + a.width / 2, b.cx + b.width / 2);
  const top = Math.min(a.cy - a.height / 2, b.cy - b.height / 2);
  const bottom = Math.max(a.cy + a.height / 2, b.cy + b.height / 2);
  return { cx: (left + right) / 2, cy: (top + bottom) / 2, width: right - left, height: bottom - top, angle: 0 };
}

/**
 * Whether a point is within a filled shape. Checked only after every line, so a
 * large zone does not hide the drawings inside it.
 */
export function hitFill(drawing: Drawing, view: Projection, at: Point): boolean {
  const look = appearance(drawing);
  if (!SHAPES.has(drawing.type) || !look.options.fill) return false;
  const p = drawing.points.map((a) => view.toPoint(a));
  if (!p[1]) return false;
  switch (drawing.type) {
    case 'circle':
      return Math.hypot(at.x - p[0].x, at.y - p[0].y) <= radiusOf(p);
    case 'ellipse': {
      const rx = Math.abs(p[1].x - p[0].x) / 2;
      const ry = Math.abs(p[1].y - p[0].y) / 2;
      return Boolean(rx && ry) &&
        ((at.x - (p[0].x + p[1].x) / 2) / rx) ** 2 + ((at.y - (p[0].y + p[1].y) / 2) / ry) ** 2 <= 1;
    }
    case 'triangle': {
      if (!p[2]) return false;
      const side = (a: Point, b: Point) => Math.sign((b.x - a.x) * (at.y - a.y) - (b.y - a.y) * (at.x - a.x));
      const signs = [side(p[0], p[1]), side(p[1], p[2]), side(p[2], p[0])];
      return !(signs.includes(1) && signs.includes(-1));
    }
    default:
      return within(at, rectBounds(look, p, view), 0);
  }
}

export function hitShape(drawing: Drawing, view: Projection, at: Point, textBox?: TextBox | null): boolean {
  if (textBox && insideBox(at, textBox)) return true;
  const look = appearance(drawing);
  const p = drawing.points.map((a) => view.toPoint(a));
  const reach = TOLERANCE + drawing.style.width;
  const near = (a: Point, b: Point) => distanceToSegment(at, a, b) <= reach;
  /** Touching any side of an open or closed run of points. */
  const nearRun = (run: Point[], closed = false) =>
    run.some((point, i) => (i > 0 ? near(run[i - 1], point) : closed && near(run[run.length - 1], point)));
  const single = drawing.type === 'hline' || drawing.type === 'vline' || drawing.type === 'hray' || drawing.type === 'cross';
  if (!single && DRAWING_META[drawing.type].clicks > 1 && !p[1]) return false;

  switch (drawing.type) {
    case 'hline': return Math.abs(at.y - p[0].y) <= TOLERANCE;
    case 'vline': return Math.abs(at.x - p[0].x) <= TOLERANCE;
    case 'hray': return near(p[0], { x: Math.max(view.width, p[0].x), y: p[0].y });
    case 'cross': return Math.abs(at.y - p[0].y) <= TOLERANCE || Math.abs(at.x - p[0].x) <= TOLERANCE;
    case 'trend':
    case 'ray':
    case 'info':
    case 'extended':
    case 'angle':
    case 'arrow': return near(...lineEnds(drawing, look, p, view));
    case 'channel': return channelLines(drawing, look, p, view).some(([a, b]) => near(a, b));
    case 'rect': {
      const b = rectBounds(look, p, view);
      if (look.options.middleLine) {
        const y = view.toY((drawing.points[0].price + drawing.points[1].price) / 2);
        if (near({ x: b.left, y }, { x: b.right, y })) return true;
      }
      // The edges; a filled rectangle's inside is covered by hitFill.
      return nearRun([{ x: b.left, y: b.top }, { x: b.right, y: b.top }, { x: b.right, y: b.bottom }, { x: b.left, y: b.bottom }], true);
    }
    case 'circle': return Math.abs(Math.hypot(at.x - p[0].x, at.y - p[0].y) - radiusOf(p)) <= reach;
    case 'ellipse': {
      const rx = Math.abs(p[1].x - p[0].x) / 2 || 1;
      const ry = Math.abs(p[1].y - p[0].y) / 2 || 1;
      const distance = Math.hypot((at.x - (p[0].x + p[1].x) / 2) / rx, (at.y - (p[0].y + p[1].y) / 2) / ry);
      return Math.abs(distance - 1) * Math.min(rx, ry) <= reach;
    }
    case 'triangle': return nearRun(p, true);
    case 'path':
    case 'brush': return nearRun(p);
    case 'highlighter':
      return p.some((point, i) => i > 0 && distanceToSegment(at, p[i - 1], point) <= highlighterWidth(drawing) / 2 + 2);
    case 'fib':
    case 'fibext':
    case 'fibchannel':
    case 'fibtime':
    case 'gannfan': return hitLevels(drawing, look, p, view, at, reach);
    case 'xabcd':
    case 'abcd':
    case 'headshoulders':
    case 'elliott':
    case 'correction': return hitPattern(drawing, p, at, reach);
    case 'measure':
    case 'pricerange':
    case 'daterange': return within(at, boundsOf(p));
    case 'long':
    case 'short': return within(at, boundsOf([{ x: p[0].x, y: p[1].y }, { x: positionRight(p), y: p[2].y }]));
    case 'callout': return near(p[0], p[1]);
    case 'pricelabel':
    case 'arrowup':
    case 'arrowdown':
    case 'flag':
    case 'sticker': return Math.hypot(at.x - p[0].x, at.y - p[0].y) <= reach + 4;
    case 'text': {
      const size = look.textStyle.size;
      return within(at, boundsOf([
        { x: p[0].x, y: p[0].y - size / 2 },
        { x: p[0].x + (drawing.text?.length ?? 1) * size * 0.6, y: p[0].y + size / 2 },
      ]));
    }
  }
}
