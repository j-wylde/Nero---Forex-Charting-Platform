import type { Point } from '@/lib/drawings/geometry';
import type { Drawing, ToolDefaults } from '@/lib/drawings/model';
import { formatCompact, formatCountdown } from '../format';
import { withAlpha, type ChartColors } from '../theme';
import { arrowHead, segment, signed, tag, type Ctx, type Projection } from './common';

/** Volume traded on the bars between two times; 0 where the market reports none. */
export function volumeBetween(view: Projection, from: number, to: number): number {
  const { candles } = view;
  const [start, end] = from <= to ? [from, to] : [to, from];
  let low = 0;
  let high = candles.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (candles[mid].time < start) low = mid + 1;
    else high = mid;
  }
  let total = 0;
  for (let i = low; i < candles.length && candles[i].time <= end; i += 1) total += candles[i].volume || 0;
  return total;
}

/** Draws the three measuring tools: price, date, and both together. */
export function drawRange(ctx: Ctx, drawing: Drawing, look: ToolDefaults, p: Point[], view: Projection, colors: ChartColors) {
  const [a, b] = drawing.points;
  if (!b) return;
  const type = drawing.type;
  const delta = b.price - a.price;
  const tone = type === 'measure' ? (delta >= 0 ? colors.accent : colors.down) : look.style.color;
  const vertical = type !== 'daterange';
  const horizontal = type !== 'pricerange';
  ctx.fillStyle = withAlpha(tone, 0.14);
  ctx.fillRect(p[0].x, p[0].y, p[1].x - p[0].x, p[1].y - p[0].y);
  ctx.strokeStyle = tone;
  ctx.fillStyle = tone;
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  const midX = (p[0].x + p[1].x) / 2;
  const midY = (p[0].y + p[1].y) / 2;
  const arrow = (from: Point, to: Point) => {
    segment(ctx, from, to);
    if (Math.hypot(to.x - from.x, to.y - from.y) > 10) arrowHead(ctx, from, to, 7);
  };
  if (vertical) {
    arrow({ x: midX, y: p[0].y }, { x: midX, y: p[1].y });
    if (!horizontal) {
      segment(ctx, { x: p[0].x, y: p[0].y }, { x: p[1].x, y: p[0].y });
      segment(ctx, { x: p[0].x, y: p[1].y }, { x: p[1].x, y: p[1].y });
    }
  }
  if (horizontal) {
    arrow({ x: p[0].x, y: midY }, { x: p[1].x, y: midY });
    if (!vertical) {
      segment(ctx, { x: p[0].x, y: p[0].y }, { x: p[0].x, y: p[1].y });
      segment(ctx, { x: p[1].x, y: p[0].y }, { x: p[1].x, y: p[1].y });
    }
  }

  const parts: string[] = [];
  if (vertical) {
    const percent = a.price ? (delta / a.price) * 100 : 0;
    const pips = view.pip ? `, ${(delta / view.pip).toFixed(1)} pips` : '';
    parts.push(`${signed(delta, view.precision)} (${percent.toFixed(2)}%${pips})`);
  }
  if (horizontal) {
    const volume = volumeBetween(view, a.time, b.time);
    const bars = view.bars(a.time, b.time);
    parts.push(`${bars} bars, ${formatCountdown(Math.abs(b.time - a.time))}${volume ? `, vol ${formatCompact(volume)}` : ''}`);
  }
  const below = Math.max(p[0].y, p[1].y) + 14;
  // Moves above the box when there is no room under it.
  const y = below + 8 > view.height ? Math.min(p[0].y, p[1].y) - 14 : below;
  tag(ctx, parts.join('  ·  '), midX, y, tone);
}
