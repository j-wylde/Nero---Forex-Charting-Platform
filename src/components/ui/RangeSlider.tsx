'use client';

interface Props {
  label: string;
  min: number;
  max: number;
  /** The widest range that can be chosen is 1 to this. */
  limit: number;
  disabled?: boolean;
  onChange: (min: number, max: number) => void;
}

/** One track with two thumbs, made of two native sliders so keys and touch work. */
export function RangeSlider({ label, min, max, limit, disabled, onChange }: Props) {
  const at = (value: number) => `${((value - 1) / (limit - 1)) * 100}%`;
  const shared = { type: 'range', min: 1, max: limit, step: 1, disabled, className: 'dual-range' } as const;

  return (
    <span className={`relative block h-6 min-w-0 flex-1 ${disabled ? 'opacity-40' : ''}`}>
      <span aria-hidden className="absolute inset-x-2 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-line">
        <span className="absolute inset-y-0 rounded-full bg-accent" style={{ left: at(min), right: `calc(100% - ${at(max)})` }} />
      </span>
      <input {...shared} aria-label={`${label} from`} value={min} onChange={(e) => onChange(Math.min(Number(e.target.value), max), max)}
        // Both thumbs at the far end: the lower one has to stay reachable.
        style={{ zIndex: min > limit / 2 ? 2 : 1 }} />
      <input {...shared} aria-label={`${label} to`} value={max} onChange={(e) => onChange(min, Math.max(Number(e.target.value), min))}
        style={{ zIndex: 1 }} />
    </span>
  );
}
