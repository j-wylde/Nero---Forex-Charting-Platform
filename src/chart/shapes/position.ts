import type { Point } from '@/lib/drawings/geometry';
import { positionOutcome, riskReward, type Drawing, type PositionOutcome, type ToolDefaults } from '@/lib/drawings/model';
import { fitLabel } from '@/lib/drawings/text';
import { formatCompact, formatPrice } from '../format';
import { withAlpha, type ChartColors } from '../theme';
import { FAMILY, segment, signed, tag, type Ctx, type Projection } from './common';

const MIN_WIDTH = 24;

/** A position stays wide enough to grab however far the chart is zoomed out. */
export const positionRight = (p: Point[]) => Math.max(p[0].x + MIN_WIDTH, p[1].x);

/** Where the trade stands, in the words shown on the tool. */
export function statusText({ state, move, ended }: PositionOutcome, precision: number): string {
  if (state === 'pending') return ended ? 'Not filled' : 'Pending · entry not reached';
  const word = state === 'target' ? 'Target hit' : state === 'stop' ? 'Stopped' : ended ? 'Closed' : 'Open';
  return `${word} ${signed(move, precision)}`;
}

export function drawPosition(
  ctx: Ctx, drawing: Drawing, look: ToolDefaults, p: Point[], view: Projection, colors: ChartColors, detailed: boolean,
) {
  const [entry, stop, target] = p;
  const [, s, t] = drawing.points;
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

  // Only a trade that price actually entered has a move to shade.
  if (outcome.filled !== null) {
    const clamp = (x: number) => Math.min(left + w, Math.max(left, x));
    const from = clamp(view.toPoint({ time: outcome.filled, price: drawing.points[0].price }).x);
    const end = view.toPoint({ time: outcome.time, price: outcome.price });
    const to = clamp(end.x);
    ctx.fillStyle = withAlpha(outcome.move >= 0 ? targetColor : stopColor, 0.18);
    ctx.fillRect(from, Math.min(entry.y, end.y), to - from, Math.abs(end.y - entry.y));
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = colors.muted;
    segment(ctx, { x: from, y: entry.y }, { x: to, y: end.y });
    ctx.setLineDash([]);
    // Marks the bar on which the entry was reached.
    ctx.fillStyle = colors.text;
    ctx.beginPath();
    ctx.arc(from, entry.y, 2.5, 0, Math.PI * 2);
    ctx.fill();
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

  const status = statusText(outcome, view.precision);
  const short = outcome.state === 'pending' ? (outcome.ended ? 'Not filled' : 'Pending') : status;
  const ratio = `R:R ${rr.ratio.toFixed(2)}`;
  // Sits in the stop zone's first row, next to the entry line.
  const down = stop.y > entry.y ? 1 : -1;
  if (Math.abs(stop.y - entry.y) >= 34) {
    place(
      [
        `${ratio} · Qty ${formatCompact(quantity)} · ${status}`, `${ratio} · Qty ${formatCompact(quantity)} · ${short}`,
        `${ratio} · ${short}`, ratio, rr.ratio.toFixed(2),
      ],
      entry.y + down * 9, colors.border, colors.text,
    );
  }
}
