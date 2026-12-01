import { distanceToSegment, extend, extendSides, type Point } from '@/lib/drawings/geometry';
import type { Drawing, Level, ToolDefaults } from '@/lib/drawings/model';
import { formatPrice } from '../format';
import { withAlpha } from '../theme';
import { DASHES, FAMILY, segment, trace, type Ctx, type Projection } from './common';

interface Row {
  level: Level;
  from: Point;
  to: Point;
  /** Price of a horizontal level; null on the tools that have none. */
  price: number | null;
}

/** The narrowest an extension's levels are drawn, so they can be read. */
const MIN_EXTENSION = 90;

/** The lines a Fibonacci or Gann tool draws, one for each ratio switched on. */
export function levelRows(drawing: Drawing, look: ToolDefaults, p: Point[], view: Projection): Row[] {
  const shown = (look.options.levels ?? []).filter((l) => l.on);
  const { extendLeft = false, extendRight = false } = look.options;
  const [a, b, c] = drawing.points;
  if (!b) return [];
  const flat = (price: number, level: Level, left: number, right: number): Row => {
    const y = view.toY(price);
    return {
      level, price,
      from: { x: extendLeft ? Math.min(0, left) : left, y },
      to: { x: extendRight ? Math.max(view.width, right) : right, y },
    };
  };
  switch (drawing.type) {
    case 'fib': {
      // Level 0 sits at the second click, level 1 at the first.
      const left = Math.min(p[0].x, p[1].x);
      const right = Math.max(p[0].x, p[1].x);
      return shown.map((l) => flat(b.price + (a.price - b.price) * l.value, l, left, right));
    }
    case 'fibext': {
      if (!c) return [];
      // The first move, projected from the end of the pullback.
      const left = Math.min(p[1].x, p[2].x);
      const right = Math.max(p[0].x, p[1].x, p[2].x, left + MIN_EXTENSION);
      return shown.map((l) => flat(c.price + (b.price - a.price) * l.value, l, left, right));
    }
    case 'fibchannel': {
      const third = p[2];
      if (!third) return [];
      const slope = p[1].x === p[0].x ? 0 : (p[1].y - p[0].y) / (p[1].x - p[0].x);
      const offset = third.y - (p[0].y + slope * (third.x - p[0].x));
      return shown.map((level) => {
        const shift = offset * level.value;
        const [from, to] = extendSides(
          { x: p[0].x, y: p[0].y + shift }, { x: p[1].x, y: p[1].y + shift },
          view.width, view.height, extendLeft, extendRight,
        );
        return { level, from, to, price: null };
      });
    }
    case 'fibtime': {
      const unit = p[1].x - p[0].x;
      if (Math.abs(unit) < 1) return [];
      return shown.map((level) => {
        const x = p[0].x + unit * level.value;
        return { level, from: { x, y: 0 }, to: { x, y: view.height }, price: null };
      });
    }
    case 'gannfan':
      return shown.map((level) => {
        const through = { x: p[1].x, y: p[0].y + (p[1].y - p[0].y) * level.value };
        const [from, to] = extend(p[0], through, view.width, view.height, false);
        return { level, from, to, price: null };
      });
    default:
      return [];
  }
}

/** "2×1" or "1×4": price units against time units. */
export const gannName = (ratio: number) =>
  ratio >= 1 ? `${+ratio.toFixed(2)}×1` : ratio > 0 ? `1×${+(1 / ratio).toFixed(0)}` : String(ratio);

export function drawLevels(
  ctx: Ctx, drawing: Drawing, look: ToolDefaults, p: Point[], view: Projection, stroke: (draw: () => void) => void,
) {
  const rows = levelRows(drawing, look, p, view);
  const { fill, fillOpacity = 0.07, levelPrices = true } = look.options;
  const { type } = drawing;

  ctx.setLineDash([]);
  if (fill) {
    for (let i = 1; i < rows.length; i += 1) {
      const upper = rows[i - 1];
      const lower = rows[i];
      // Extension targets beyond the first move are left unshaded, to stay readable.
      if (type === 'fib' && (lower.level.value > 1 || upper.level.value < 0)) continue;
      ctx.fillStyle = withAlpha(lower.level.color, fillOpacity);
      trace(ctx, [upper.from, upper.to, lower.to, lower.from], true);
      ctx.fill();
    }
  }

  ctx.setLineDash(DASHES[look.style.dash]);
  for (const row of rows) {
    ctx.strokeStyle = row.level.color;
    stroke(() => segment(ctx, row.from, row.to));
  }

  ctx.font = `11px ${FAMILY}`;
  for (const row of rows) {
    ctx.fillStyle = row.level.color;
    if (row.price !== null) {
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      const price = levelPrices ? `  (${formatPrice(row.price, view.precision)})` : '';
      ctx.fillText(`${row.level.value}${price}`, Math.max(0, row.from.x) + 4, row.from.y - 2);
    } else if (type === 'fibtime') {
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(String(row.level.value), row.from.x + 3, view.height - 4);
    } else if (type === 'fibchannel') {
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      const start = row.from.x <= row.to.x ? row.from : row.to;
      ctx.fillText(String(row.level.value), Math.max(24, start.x - 4), start.y);
    } else {
      // Gann labels sit on the line, level with the second point.
      const through = { x: p[1].x, y: p[0].y + (p[1].y - p[0].y) * row.level.value };
      const inside = through.y >= 12 && through.y <= view.height - 4;
      const slope = (through.y - p[0].y) / (through.x - p[0].x || 1);
      const y = inside ? through.y : Math.max(12, Math.min(view.height - 4, through.y));
      const x = inside ? through.x : p[0].x + (y - p[0].y) / (slope || 1);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(gannName(row.level.value), x + 3, y - 1);
    }
  }

  // The clicked points joined up, showing what the levels were measured from.
  if (type === 'fib' || type === 'fibext' || type === 'fibchannel' || type === 'fibtime') {
    ctx.strokeStyle = withAlpha(look.style.color, 0.7);
    ctx.setLineDash([4, 4]);
    trace(ctx, type === 'fibchannel' ? p.slice(0, 2) : p);
    ctx.stroke();
  }
}

export function hitLevels(drawing: Drawing, look: ToolDefaults, p: Point[], view: Projection, at: Point, reach: number): boolean {
  if (levelRows(drawing, look, p, view).some((row) => distanceToSegment(at, row.from, row.to) <= reach)) return true;
  return p.some((point, i) => i > 0 && distanceToSegment(at, p[i - 1], point) <= reach);
}
