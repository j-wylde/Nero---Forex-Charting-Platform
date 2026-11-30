'use client';

import { useState, type PointerEvent } from 'react';

interface Props {
  label: string;
  points: Array<{ time: number; value: number }>;
  color: string;
  format: (value: number) => string;
}

const W = 600;
const H = 100;
/** Points drawn; longer series keep each bucket's low and high. */
const MAX_POINTS = 600;

function thin(points: Props['points']) {
  if (points.length <= MAX_POINTS) return points;
  const size = Math.ceil(points.length / (MAX_POINTS / 2));
  const out: Props['points'] = [];
  for (let i = 0; i < points.length; i += size) {
    const bucket = points.slice(i, i + size);
    let low = bucket[0];
    let high = bucket[0];
    for (const p of bucket) {
      if (p.value < low.value) low = p;
      if (p.value > high.value) high = p;
    }
    out.push(...(low.time <= high.time ? [low, high] : [high, low]));
  }
  out.push(points[points.length - 1]);
  return out;
}

/** A small line chart with a readout under the pointer. */
export function LineChart({ label, points: all, color, format }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const points = thin(all);
  if (points.length < 2) return null;
  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const x = (i: number) => (i / (points.length - 1)) * W;
  const y = (v: number) => H - 4 - ((v - min) / span) * (H - 8);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join('');
  const date = (time: number) => new Date(time * 1000).toISOString().slice(0, 10);
  const shown = hover === null ? points[points.length - 1] : points[Math.min(hover, points.length - 1)];
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setHover(Math.round(Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)) * (points.length - 1)));
  };

  return (
    <figure className="min-w-0">
      <figcaption className="flex justify-between gap-2 text-xs">
        <span className="font-semibold">{label}</span>
        <span className="text-mute">{date(shown.time)} · <span className="text-ink">{format(shown.value)}</span></span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mt-1 h-24 w-full rounded border border-line"
        role="img" aria-label={`${label}, from ${format(points[0].value)} to ${format(points[points.length - 1].value)}`}
        onPointerMove={move} onPointerLeave={() => setHover(null)}>
        <path d={path} fill="none" stroke={color} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1="0" y2={H} stroke="var(--mute)" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />}
      </svg>
      <div className="flex justify-between text-[11px] text-mute">
        <span>{date(points[0].time)}</span>
        <span>low {format(min)} · high {format(max)}</span>
        <span>{date(points[points.length - 1].time)}</span>
      </div>
    </figure>
  );
}
