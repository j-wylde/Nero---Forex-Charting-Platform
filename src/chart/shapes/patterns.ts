import { distanceToSegment, type Point } from '@/lib/drawings/geometry';
import { PATTERN_LABELS, type Drawing, type ToolDefaults } from '@/lib/drawings/model';
import { patternRatios } from '@/lib/drawings/patterns';
import { withAlpha, type ChartColors } from '../theme';
import { DASHES, middle, segment, tag, trace, type Ctx } from './common';

/** Triangles shaded behind each pattern, as point indices. */
const FILLS: Partial<Record<Drawing['type'], number[][]>> = {
  xabcd: [[0, 1, 2], [2, 3, 4]],
  headshoulders: [[0, 1, 2], [2, 3, 4], [4, 5, 6]],
};

export function drawPattern(ctx: Ctx, drawing: Drawing, look: ToolDefaults, p: Point[], colors: ChartColors) {
  const { color, dash } = look.style;
  const { fill, fillColor, fillOpacity = 0.12 } = look.options;
  if (fill) {
    ctx.fillStyle = withAlpha(fillColor || color, fillOpacity);
    for (const corners of FILLS[drawing.type] ?? []) {
      if (corners.some((i) => !p[i])) continue;
      trace(ctx, corners.map((i) => p[i]), true);
      ctx.fill();
    }
  }
  ctx.setLineDash(DASHES[dash]);
  trace(ctx, p);
  ctx.stroke();

  ctx.save();
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  const ratios = patternRatios(drawing.type, drawing.points);
  for (const { from, to } of ratios) segment(ctx, p[from], p[to]);
  // The neckline of a head and shoulders runs under the whole pattern.
  if (drawing.type === 'headshoulders' && p[4]) {
    const slope = (p[4].y - p[2].y) / (p[4].x - p[2].x || 1);
    const at = (x: number) => ({ x, y: p[2].y + slope * (x - p[2].x) });
    segment(ctx, at(p[0].x), at(p[p.length - 1].x));
  }
  ctx.restore();
  for (const { from, to, value } of ratios) {
    const at = middle(p[from], p[to]);
    tag(ctx, value.toFixed(3), at.x, at.y, withAlpha(color, 0.95), '#ffffff', 10);
  }

  const labels = PATTERN_LABELS[drawing.type] ?? [];
  p.forEach((point, i) => {
    if (!labels[i]) return;
    // Above a high, below a low, judged against the neighbouring points.
    const neighbours = [p[i - 1], p[i + 1]].filter(Boolean);
    const high = neighbours.length ? neighbours.reduce((sum, n) => sum + n.y, 0) / neighbours.length > point.y : true;
    tag(ctx, labels[i], point.x, point.y + (high ? -14 : 14), withAlpha(colors.background, 0.85), color, 11);
  });
}

export function hitPattern(drawing: Drawing, p: Point[], at: Point, reach: number): boolean {
  if (p.some((point, i) => i > 0 && distanceToSegment(at, p[i - 1], point) <= reach)) return true;
  return patternRatios(drawing.type, drawing.points).some(({ from, to }) => distanceToSegment(at, p[from], p[to]) <= reach);
}
