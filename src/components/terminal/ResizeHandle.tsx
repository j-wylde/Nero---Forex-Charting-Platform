'use client';

interface Props {
  axis: 'x' | 'y';
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  label?: string;
  /** Shows a grip, for an edge whose dragging would otherwise go unnoticed. */
  grip?: boolean;
}

/** Drag or arrow-key resizer on the leading edge of a right or bottom panel. */
export function ResizeHandle({ axis, value, min, max, onChange, label = 'Resize panel', grip }: Props) {
  const clamp = (v: number) => Math.round(Math.max(min, Math.min(max, v)));
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      className={`absolute z-20 touch-none hover:bg-accent/50 ${axis === 'x' ? 'inset-y-0 -left-0.5 hidden w-1 lg:block' : grip ? 'inset-x-0 -top-1.5 flex h-3 items-center justify-center' : 'inset-x-0 -top-0.5 h-1'} ${axis === 'x' ? 'cursor-col-resize' : 'cursor-row-resize'}`}
      onKeyDown={(e) => {
        const grow = axis === 'x' ? 'ArrowLeft' : 'ArrowUp';
        const shrink = axis === 'x' ? 'ArrowRight' : 'ArrowDown';
        if (e.key === grow) onChange(clamp(value + 20));
        if (e.key === shrink) onChange(clamp(value - 20));
      }}
      onPointerDown={(e) => {
        e.preventDefault();
        const target = e.currentTarget;
        const start = axis === 'x' ? e.clientX : e.clientY;
        target.setPointerCapture(e.pointerId);
        const move = (m: PointerEvent) => onChange(clamp(value + start - (axis === 'x' ? m.clientX : m.clientY)));
        const stop = () => {
          target.removeEventListener('pointermove', move);
          target.removeEventListener('lostpointercapture', stop);
        };
        target.addEventListener('pointermove', move);
        target.addEventListener('lostpointercapture', stop);
      }}
    >
      {grip && <span aria-hidden className="h-1 w-9 rounded-full bg-mute/50" />}
    </div>
  );
}
