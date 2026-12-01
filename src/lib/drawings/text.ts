import type { Point } from './geometry';
import type { HAlign, VAlign } from './model';

/** A possibly rotated rectangle holding a drawing's text. */
export interface TextBox {
  cx: number;
  cy: number;
  width: number;
  height: number;
  /** Radians. */
  angle: number;
}

const PAD = 6;

/**
 * Places a text box along the segment a→b: left, centre or right along it, and
 * above, on or below it. The segment is read left to right so text stays upright.
 */
export function alignOnSegment(
  a: Point, b: Point, width: number, height: number, h: HAlign, v: VAlign,
  insets: { start?: number; end?: number } = {},
): TextBox {
  const flip = b.x < a.x || (b.x === a.x && b.y > a.y);
  const from = flip ? b : a;
  const to = flip ? a : b;
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const along =
    h === 'left' ? width / 2 + PAD + (insets.start ?? 0)
    : h === 'right' ? length - width / 2 - PAD - (insets.end ?? 0)
    : length / 2;
  const away = v === 'top' ? height / 2 + 3 : v === 'bottom' ? -(height / 2 + 3) : 0;
  // (sin, -cos) is the normal pointing towards the top of the screen.
  return {
    cx: from.x + Math.cos(angle) * along + Math.sin(angle) * away,
    cy: from.y + Math.sin(angle) * along - Math.cos(angle) * away,
    width, height, angle,
  };
}

/**
 * Slides a text box back along its line when it would hang over a side of the
 * pane, as it can at the far end of a ray.
 */
export function keepInside(box: TextBox, width: number, height: number): TextBox {
  const cos = Math.cos(box.angle);
  const sin = Math.sin(box.angle);
  const halfX = Math.abs((box.width / 2) * cos) + Math.abs((box.height / 2) * sin);
  const halfY = Math.abs((box.width / 2) * sin) + Math.abs((box.height / 2) * cos);
  /** How far the box must move to fit between 2 and `size - 2`; 0 when it cannot fit. */
  const shift = (centre: number, half: number, size: number) =>
    half * 2 > size - 4 ? 0 : Math.max(0, 2 - (centre - half)) - Math.max(0, centre + half - (size - 2));
  let { cx, cy } = box;
  const dx = shift(cx, halfX, width);
  if (dx && Math.abs(cos) > 0.2) {
    cx += dx;
    cy += (dx * sin) / cos;
  } else cx += dx;
  const dy = shift(cy, halfY, height);
  if (dy && Math.abs(sin) > 0.2) {
    cx += (dy * cos) / sin;
    cy += dy;
  } else cy += dy;
  return { ...box, cx, cy };
}

/** Places a text box inside the rectangle spanned by two corners. */
export function alignInRect(a: Point, b: Point, width: number, height: number, h: HAlign, v: VAlign): TextBox {
  const left = Math.min(a.x, b.x);
  const right = Math.max(a.x, b.x);
  const top = Math.min(a.y, b.y);
  const bottom = Math.max(a.y, b.y);
  return {
    cx: h === 'left' ? left + PAD + width / 2 : h === 'right' ? right - PAD - width / 2 : (left + right) / 2,
    cy: v === 'top' ? top + 4 + height / 2 : v === 'bottom' ? bottom - 4 - height / 2 : (top + bottom) / 2,
    width, height, angle: 0,
  };
}

export function insideBox(at: Point, box: TextBox, tolerance = 3): boolean {
  const dx = at.x - box.cx;
  const dy = at.y - box.cy;
  const cos = Math.cos(-box.angle);
  const sin = Math.sin(-box.angle);
  return (
    Math.abs(dx * cos - dy * sin) <= box.width / 2 + tolerance &&
    Math.abs(dx * sin + dy * cos) <= box.height / 2 + tolerance
  );
}

/** Breaks text into lines no wider than `maxWidth`, keeping typed line breaks. */
export function wrapText(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (!line || measure(next) <= maxWidth) line = next;
      else {
        lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  return lines;
}

/** First candidate that fits, longest first; null when none does. */
export function fitLabel(candidates: string[], maxWidth: number, measure: (s: string) => number): string | null {
  return candidates.find((c) => measure(c) <= maxWidth) ?? null;
}
