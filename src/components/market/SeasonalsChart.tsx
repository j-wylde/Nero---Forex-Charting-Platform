'use client';

import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { Season } from '@/lib/market/performance';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Where each labelled month starts, as a fraction of the year. */
const MARKS = [0, 3, 6, 9].map((m) => ({ label: MONTHS[m], at: Date.UTC(2001, m, 1) - Date.UTC(2001, 0, 1) }))
  .map((m) => ({ ...m, at: m.at / (364 * 86_400_000) }));

export const seasonColor = (index: number) => `var(--series-${(index % 5) + 1})`;
export const signed = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}%`;
const dayLabel = (at: number) => new Date(Date.UTC(2001, 0, 1) + Math.round(at * 364) * 86_400_000)
  .toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** The newest value on or before a point of the year; undefined before the path starts or after it ends. */
function valueAt(season: Season, at: number): number | undefined {
  const last = season.points.at(-1);
  if (!last || at > last.at + 0.012) return undefined;
  let found: number | undefined;
  for (const p of season.points) {
    if (p.at > at + 0.0015) break;
    found = p.percent;
  }
  return found;
}

/** Each year's path through the calendar, from the same starting line. */
export function SeasonalsChart({ seasons, height = 130 }: { seasons: Season[]; height?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(280);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const node = box.current;
    if (!node) return;
    const observer = new ResizeObserver(() => setWidth(Math.max(120, node.clientWidth)));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const values = seasons.flatMap((s) => s.points.map((p) => p.percent));
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const span = max - min || 1;
  const right = 46;
  const plot = width - right;
  const x = (at: number) => 1 + at * (plot - 2);
  const y = (percent: number) => 8 + ((max - percent) / span) * (height - 28);
  const ticks = [max, 0, min].filter((v, i, all) => all.findIndex((o) => Math.abs(y(o) - y(v)) < 12) === i);

  const move = (e: PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setHover(Math.min(1, Math.max(0, (e.clientX - rect.left - 1) / (plot - 2))));
  };

  return (
    <div ref={box} className="min-w-0">
      <svg width={width} height={height} role="img" className="block touch-pan-y select-none"
        aria-label={`Seasonal change by year: ${seasons.map((s) => `${s.year} ${signed(s.points.at(-1)!.percent)}`).join(', ')}`}
        onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)}>
        {MARKS.map((m) => (
          <g key={m.label}>
            <line x1={x(m.at)} x2={x(m.at)} y1={4} y2={height - 18} stroke="var(--line)" strokeDasharray="3 4" />
            <text x={x(m.at)} y={height - 5} fontSize={11} fill="var(--mute)">{m.label}</text>
          </g>
        ))}
        <line x1={0} x2={plot} y1={y(0)} y2={y(0)} stroke="var(--mute)" strokeOpacity={0.6} />
        {ticks.map((v) => (
          <text key={v} x={width - 2} y={y(v) + 4} fontSize={10.5} textAnchor="end" fill="var(--mute)">
            {v > 0 ? '+' : v < 0 ? '−' : ''}{Math.abs(v).toFixed(Math.abs(v) >= 100 ? 0 : 1)}%
          </text>
        ))}
        {/* Drawn oldest first, so the current year lies on top. */}
        {seasons.map((s, i) => ({ s, i })).reverse().map(({ s, i }) => (
          <g key={s.year}>
            <path fill="none" stroke={seasonColor(i)} strokeWidth={i === 0 ? 2.25 : 1.4} strokeLinejoin="round"
              d={s.points.map((p, j) => `${j ? 'L' : 'M'}${x(p.at).toFixed(1)} ${y(p.percent).toFixed(1)}`).join('')} />
            {i === 0 && <circle cx={x(s.points.at(-1)!.at)} cy={y(s.points.at(-1)!.percent)} r={4} fill={seasonColor(i)} stroke="var(--panel)" strokeWidth={2} />}
          </g>
        ))}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={4} y2={height - 18} stroke="var(--ink)" strokeOpacity={0.55} />}
      </svg>
      {/* The legend doubles as the readout for the date under the pointer. */}
      <p className="mt-1 text-center text-[11px] text-mute">{hover === null ? 'Change since the previous year’s close' : dayLabel(hover)}</p>
      <ul className="mt-0.5 flex flex-wrap justify-center gap-x-3 gap-y-0.5 text-[11px]">
        {seasons.map((s, i) => {
          const value = hover === null ? s.points.at(-1)!.percent : valueAt(s, hover);
          return (
            <li key={s.year} className="flex items-center gap-1">
              <span aria-hidden className="size-2 rounded-full" style={{ background: seasonColor(i) }} />
              <span>{s.year}</span>
              <span className="text-mute tabular-nums">{value === undefined ? '—' : signed(value)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
