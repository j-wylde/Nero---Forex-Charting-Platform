import type { Point } from '@/lib/drawings/geometry';
import { STICKERS, type Drawing, type ToolDefaults } from '@/lib/drawings/model';
import { wrapText, type TextBox } from '@/lib/drawings/text';
import { formatPrice } from '../format';
import { FAMILY, segment, trace, type Ctx, type Projection } from './common';

/** Size of the arrow and flag marks, in pixels. */
export const MARK = 22;

const fontOf = ({ size, bold, italic }: ToolDefaults['textStyle']) =>
  `${italic ? 'italic ' : ''}${bold ? '700' : '400'} ${size}px ${FAMILY}`;

function bubble(ctx: Ctx, lines: string[], look: ToolDefaults, cx: number, cy: number): TextBox {
  const { size, color } = look.textStyle;
  ctx.font = fontOf(look.textStyle);
  const width = Math.max(24, ...lines.map((line) => ctx.measureText(line).width)) + 18;
  const height = lines.length * size * 1.3 + 10;
  ctx.fillStyle = look.style.color;
  ctx.beginPath();
  ctx.roundRect(cx - width / 2, cy - height / 2, width, height, 6);
  ctx.fill();
  ctx.fillStyle = color || '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach((line, i) => ctx.fillText(line, cx, cy - height / 2 + 5 + size * 1.3 * (i + 0.5)));
  return { cx, cy, width, height, angle: 0 };
}

/**
 * Paints the tools made of a marker or a speech bubble. Returns the area they
 * cover, which is what picks them up.
 */
export function drawAnnotation(ctx: Ctx, drawing: Drawing, look: ToolDefaults, p: Point[], view: Projection): TextBox | null {
  const [at, second] = p;
  const { color } = look.style;
  ctx.setLineDash([]);
  switch (drawing.type) {
    case 'callout': {
      if (!second) return null;
      ctx.font = fontOf(look.textStyle);
      const lines = wrapText(drawing.text?.trim() ? drawing.text : 'Callout', 220, (s) => ctx.measureText(s).width);
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1, look.style.width);
      segment(ctx, at, second);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(at.x, at.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
      return bubble(ctx, lines, look, second.x, second.y);
    }
    case 'pricelabel': {
      const lines = [formatPrice(drawing.points[0].price, view.precision), ...(drawing.text?.trim() ? drawing.text.split('\n') : [])];
      ctx.font = fontOf(look.textStyle);
      const width = Math.max(24, ...lines.map((line) => ctx.measureText(line).width)) + 18;
      const height = lines.length * look.textStyle.size * 1.3 + 10;
      const cx = at.x + width / 2 - 6;
      const cy = at.y - height / 2 - 9;
      ctx.fillStyle = color;
      trace(ctx, [at, { x: at.x + 4, y: at.y - 11 }, { x: at.x + 14, y: at.y - 11 }], true);
      ctx.fill();
      return bubble(ctx, lines, look, cx, cy);
    }
    case 'arrowup':
    case 'arrowdown': {
      const way = drawing.type === 'arrowup' ? 1 : -1;
      const y = (offset: number) => at.y + offset * way;
      ctx.fillStyle = color;
      trace(ctx, [
        at, { x: at.x + 9, y: y(10) }, { x: at.x + 3.5, y: y(10) }, { x: at.x + 3.5, y: y(MARK) },
        { x: at.x - 3.5, y: y(MARK) }, { x: at.x - 3.5, y: y(10) }, { x: at.x - 9, y: y(10) },
      ], true);
      ctx.fill();
      return { cx: at.x, cy: y(MARK / 2), width: 18, height: MARK, angle: 0 };
    }
    case 'flag': {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      segment(ctx, at, { x: at.x, y: at.y - MARK - 4 });
      ctx.fillStyle = color;
      trace(ctx, [{ x: at.x, y: at.y - MARK - 4 }, { x: at.x + 17, y: at.y - MARK + 2 }, { x: at.x, y: at.y - MARK + 8 }], true);
      ctx.fill();
      return { cx: at.x + 7, cy: at.y - (MARK + 4) / 2, width: 20, height: MARK + 4, angle: 0 };
    }
    case 'sticker': {
      const size = look.textStyle.size;
      const picture = STICKERS.includes(look.options.sticker ?? '') ? look.options.sticker! : STICKERS[0];
      ctx.font = `${size}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(picture, at.x, at.y);
      return { cx: at.x, cy: at.y, width: size * 1.15, height: size * 1.15, angle: 0 };
    }
    default:
      return null;
  }
}

/** Where a marker's label goes: under an up arrow, over a down arrow, beside a flag. */
export function markLabel(drawing: Drawing, at: Point, width: number, height: number): TextBox | null {
  const box = (cx: number, cy: number): TextBox => ({ cx, cy, width, height, angle: 0 });
  if (drawing.type === 'arrowup') return box(at.x, at.y + MARK + 4 + height / 2);
  if (drawing.type === 'arrowdown') return box(at.x, at.y - MARK - 4 - height / 2);
  if (drawing.type === 'flag') return box(at.x + 22 + width / 2, at.y - MARK + 2);
  return null;
}
