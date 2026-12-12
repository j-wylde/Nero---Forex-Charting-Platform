'use client';

import { useId } from 'react';
import { niceTicks } from '@/lib/analytics/sessionStats';

/** Small dependency-free SVG charts for the session analytics. Colours come from the app theme classes. */

const W = 560;
const H = 220;
const M = { l: 52, r: 12, t: 10, b: 26 };
const UP = 'var(--up)';
const DOWN = 'var(--down)';
export const GOOD = 'text-up';
export const BAD = 'text-down';

const fmt = (v: number) => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)}k` : Number(v.toFixed(2)).toString());

function Frame({ children, label }: { children: React.ReactNode; label: string }) {
  return <svg role="img" aria-label={label} viewBox={`0 0 ${W} ${H}`} className="h-auto w-full text-mute">{children}</svg>;
}

function YAxis({ ticks, y }: { ticks: number[]; y: (v: number) => number }) {
  return (
    <g fontSize="10">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={M.l} x2={W - M.r} y1={y(t)} y2={y(t)} stroke="currentColor" opacity={t === 0 ? 0.5 : 0.15} />
          <text x={M.l - 6} y={y(t) + 3} textAnchor="end" fill="currentColor">{fmt(t)}</text>
        </g>
      ))}
    </g>
  );
}

export function LineChart({ points, label, format = fmt }: { points: Array<{ x: number; y: number }>; label: string; format?: (v: number) => string }) {
  const id = useId();
  if (points.length < 1) return <Empty />;
  const ys = points.map((p) => p.y);
  const { ticks, min, max } = niceTicks(Math.min(0, ...ys), Math.max(0, ...ys));
  const xs = points.map((p) => p.x);
  const x0 = Math.min(...xs);
  const span = Math.max(...xs) - x0 || 1;
  const x = (v: number) => M.l + ((v - x0) / span) * (W - M.l - M.r);
  const y = (v: number) => H - M.b - ((v - min) / (max - min || 1)) * (H - M.t - M.b);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.x).toFixed(1)},${y(p.y).toFixed(1)}`).join(' ');
  const last = points[points.length - 1];
  return (
    <Frame label={label}>
      <YAxis ticks={ticks} y={y} />
      <defs>
        <clipPath id={`${id}u`}><rect x={M.l} y={0} width={W} height={y(0)} /></clipPath>
        <clipPath id={`${id}d`}><rect x={M.l} y={y(0)} width={W} height={H} /></clipPath>
      </defs>
      {[['u', UP], ['d', DOWN]].map(([k, c]) => (
        <g key={k} clipPath={`url(#${id}${k})`}>
          <path d={`${path} L${x(last.x)},${y(0)} L${x(points[0].x)},${y(0)} Z`} fill={c} opacity={0.18} />
          <path d={path} fill="none" stroke={c} strokeWidth="1.6" />
        </g>
      ))}
      <title>{`${label}: ${format(last.y)}`}</title>
    </Frame>
  );
}

export function Bars({ items, label, format = fmt, signed = true }: {
  items: Array<{ label: string; value: number; note?: string }>; label: string; format?: (v: number) => string; signed?: boolean;
}) {
  if (!items.some((i) => i.value !== 0)) return <Empty />;
  const vals = items.map((i) => i.value);
  const { ticks, min, max } = niceTicks(Math.min(0, ...vals), Math.max(0, ...vals));
  const y = (v: number) => H - M.b - ((v - min) / (max - min || 1)) * (H - M.t - M.b);
  const slot = (W - M.l - M.r) / items.length;
  const every = Math.ceil(items.length / 12);
  return (
    <Frame label={label}>
      <YAxis ticks={ticks} y={y} />
      {items.map((it, i) => {
        const top = Math.min(y(it.value), y(0));
        return (
          <g key={it.label}>
            <rect x={M.l + i * slot + slot * 0.15} width={slot * 0.7} y={top} height={Math.max(it.value === 0 ? 0 : 1, Math.abs(y(it.value) - y(0)))}
              fill={!signed || it.value >= 0 ? UP : DOWN}><title>{`${it.label}: ${format(it.value)}${it.note ? ` · ${it.note}` : ''}`}</title></rect>
            {i % every === 0 && <text x={M.l + i * slot + slot / 2} y={H - 8} textAnchor="middle" fontSize="10" fill="currentColor">{it.label}</text>}
          </g>
        );
      })}
    </Frame>
  );
}

export function Scatter({ points, label, xLabel, yFormat = fmt, xFormat = fmt }: {
  points: Array<{ x: number; y: number }>; label: string; xLabel: string; yFormat?: (v: number) => string; xFormat?: (v: number) => string;
}) {
  if (!points.length) return <Empty />;
  const ys = points.map((p) => p.y);
  const { ticks, min, max } = niceTicks(Math.min(0, ...ys), Math.max(0, ...ys));
  const xt = niceTicks(0, Math.max(...points.map((p) => p.x)), 5);
  const x = (v: number) => M.l + ((v - xt.min) / (xt.max - xt.min || 1)) * (W - M.l - M.r);
  const y = (v: number) => H - M.b - ((v - min) / (max - min || 1)) * (H - M.t - M.b);
  return (
    <Frame label={label}>
      <YAxis ticks={ticks} y={y} />
      {xt.ticks.map((t) => <text key={t} x={x(t)} y={H - 8} textAnchor="middle" fontSize="10" fill="currentColor">{xFormat(t)}</text>)}
      {points.map((p, i) => (
        <circle key={i} cx={x(p.x)} cy={y(p.y)} r="3.5" fill={p.y >= 0 ? UP : DOWN} opacity="0.85"><title>{`${xLabel} ${xFormat(p.x)}: ${yFormat(p.y)}`}</title></circle>
      ))}
    </Frame>
  );
}

/** Three-axis radar (London, New York, Other). Values are scaled to the largest. */
export function Radar({ axes, label }: { axes: Array<{ label: string; value: number | null; text: string }>; label: string }) {
  const size = 200;
  const c = size / 2;
  const r = 70;
  const max = Math.max(0, ...axes.map((a) => a.value ?? 0));
  if (!max) return <Empty height="h-[200px]" />;
  const at = (i: number, k: number): [number, number] => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / axes.length;
    return [c + Math.cos(angle) * r * k, c + Math.sin(angle) * r * k];
  };
  const poly = (k: (i: number) => number) => axes.map((_, i) => at(i, k(i)).join(',')).join(' ');
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} className="mx-auto h-auto w-full max-w-[220px] text-mute">
      {[0.33, 0.66, 1].map((k) => <polygon key={k} points={poly(() => k)} fill="none" stroke="currentColor" opacity="0.25" />)}
      <polygon points={poly((i) => Math.max(0.02, (axes[i].value ?? 0) / max))} fill={UP} fillOpacity="0.25" stroke={UP} strokeWidth="1.5" />
      {axes.map((a, i) => {
        const [tx, ty] = at(i, 1.32);
        return <text key={a.label} x={tx} y={ty} textAnchor="middle" fontSize="10" fill="currentColor">{a.label}<title>{`${a.label}: ${a.text}`}</title></text>;
      })}
    </svg>
  );
}

/** Min / Q1 / median / Q3 / max on one line. */
export function BoxPlot({ stats, format }: { stats: { min: number; q1: number; median: number; q3: number; max: number }; format: (v: number) => string }) {
  const span = stats.max - stats.min || 1;
  const p = (v: number) => `${((v - stats.min) / span) * 100}%`;
  return (
    <div className="relative my-3 h-6" role="img" aria-label={`Range ${format(stats.min)} to ${format(stats.max)}, median ${format(stats.median)}`}>
      <div className="absolute top-1/2 h-px w-full bg-line" />
      <div className="absolute top-1 h-4 rounded-sm border border-up bg-up/20" style={{ left: p(stats.q1), width: `calc(${p(stats.q3)} - ${p(stats.q1)} + 2px)` }} />
      <div className="absolute top-0 h-6 w-0.5 bg-up" style={{ left: p(stats.median) }} />
    </div>
  );
}

export function Empty({ height = 'h-[120px]', text = 'No data yet.' }: { height?: string; text?: string }) {
  return <div className={`flex ${height} items-center justify-center text-[12px] text-mute`}>{text}</div>;
}
