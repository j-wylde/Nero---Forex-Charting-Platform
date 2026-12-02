'use client';

import { useEffect, useRef, useState } from 'react';
import { joinColor, splitColor } from '@/lib/drawings/color';

const GRAYS = ['#ffffff', '#e0e3eb', '#c9ced8', '#b2b5be', '#9598a1', '#787b86', '#5d606b', '#434651', '#2a2e39', '#000000'];
/** Ten hues, from pale to deep. */
const HUES = [
  ['#fccbcd', '#ffe0b2', '#fff9c4', '#c8e6c9', '#ace5dc', '#b2ebf2', '#bbd9fb', '#d1c4e9', '#e1bee7', '#f8bbd0'],
  ['#f77c80', '#ffb74d', '#fff176', '#81c784', '#42bda8', '#4dd0e1', '#5b9cf6', '#9575cd', '#ba68c8', '#f06292'],
  ['#f23645', '#ff9800', '#ffeb3b', '#4caf50', '#089981', '#00bcd4', '#2962ff', '#673ab7', '#9c27b0', '#e91e63'],
  ['#b22833', '#f57c00', '#fbc02d', '#388e3c', '#056656', '#0097a7', '#1848cc', '#512da8', '#7b1fa2', '#c2185b'],
  ['#801922', '#e65100', '#f57f17', '#1b5e20', '#00332a', '#006064', '#0c3299', '#311b92', '#4a148c', '#880e4f'],
];

interface Props {
  label: string;
  value: string;
  onChange: (color: string) => void;
}

/**
 * A swatch that opens a palette beside it. The palette is laid out in the page
 * flow, so a surrounding dialog can neither clip it nor cover it.
 */
export function ColorField({ label, value, onChange }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-label={label} aria-expanded={open} data-tip={label} onClick={() => setOpen((v) => !v)}
        className={`touch-target size-7 shrink-0 rounded border p-0.5 ${open ? 'border-accent' : 'border-line'}`}>
        <span aria-hidden className="block size-full rounded-sm" style={{ background: value }} />
      </button>
      {open && (
        <div role="group" aria-label={`${label} palette`} className="order-last w-full rounded-md border border-line bg-panel p-2">
          <div className="mx-auto grid w-fit grid-cols-10 gap-1">
            {[GRAYS, ...HUES].flat().map((color) => (
              <button key={color} type="button" aria-label={color} aria-pressed={color === value.toLowerCase()}
                onClick={() => { onChange(color); setOpen(false); }}
                className={`size-5 rounded-sm border sm:size-6 ${color === value.toLowerCase() ? 'border-ink ring-1 ring-ink' : 'border-black/15'}`}
                style={{ background: color }} />
            ))}
          </div>
          <label className="mt-2 flex items-center justify-center gap-2 text-[11px] text-mute">
            Custom colour
            <input type="color" aria-label={`${label} custom`} value={value} onChange={(e) => onChange(e.target.value)}
              className="h-7 w-10 cursor-pointer rounded bg-transparent" />
          </label>
        </div>
      )}
    </>
  );
}

interface OpacityProps {
  label: string;
  /** `#rrggbb` or `#rrggbbaa`. */
  value: string;
  onChange: (color: string) => void;
  /** When given, the opacity slider edits this value (0–1) instead of the colour's own alpha. */
  opacity?: number;
  onOpacity?: (opacity: number) => void;
  /** Lowest opacity the slider offers, as a fraction. */
  minOpacity?: number;
  className?: string;
}

/**
 * A swatch that opens a popover with the palette and an opacity slider with a
 * percentage field, like the colour menu of the drawing tools it follows.
 * The popover opens upward when the swatch sits in the lower half of the window.
 */
export function ColorOpacityField({ label, value, onChange, opacity, onOpacity, minOpacity = 0, className = '' }: OpacityProps) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const { rgb, alpha } = splitColor(value);
  const shown = opacity ?? alpha;
  const percent = Math.round(shown * 100);
  const applyOpacity = (next: number) => {
    const clamped = Math.min(1, Math.max(minOpacity, next));
    if (onOpacity) onOpacity(clamped);
    else onChange(joinColor(rgb, clamped));
  };
  const pick = (color: string) => onChange(onOpacity ? color : joinColor(color, alpha));

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key, true); };
  }, [open]);

  const toggle = () => {
    if (!open) setUp((root.current?.getBoundingClientRect().top ?? 0) > window.innerHeight / 2);
    setOpen((v) => !v);
  };

  return (
    <span ref={root} className={`relative inline-flex ${className}`}>
      <button type="button" aria-label={label} aria-expanded={open} data-tip={label} onClick={toggle}
        className={`touch-target size-7 shrink-0 rounded border p-0.5 ${open ? 'border-accent' : 'border-line'}`}>
        <span aria-hidden className="block size-full rounded-sm"
          style={{ backgroundColor: rgb, opacity: shown, backgroundImage: 'none' }} />
      </button>
      {open && (
        <div role="group" aria-label={`${label} palette`}
          onClick={(e) => { if (!(e.target as HTMLElement).closest('button,input,select')) e.preventDefault(); }}
          className={`anim-pop absolute right-0 z-40 w-[17rem] max-w-[calc(100vw-1.5rem)] rounded-md border border-line bg-raised p-2 shadow-xl shadow-black/30 ${up ? 'bottom-full mb-1' : 'top-full mt-1'}`}>
          <div className="grid grid-cols-10 gap-1">
            {[GRAYS, ...HUES].flat().map((color) => (
              <button key={color} type="button" aria-label={color} aria-pressed={color === rgb.toLowerCase()}
                onClick={() => pick(color)}
                className={`aspect-square rounded-sm border ${color === rgb.toLowerCase() ? 'border-ink ring-1 ring-ink' : 'border-black/15'}`}
                style={{ background: color }} />
            ))}
          </div>
          <label className="mt-2 flex items-center justify-between gap-2 text-[11px] text-mute">
            Custom colour
            <input type="color" aria-label={`${label} custom`} value={rgb} onChange={(e) => pick(e.target.value)}
              className="h-7 w-10 cursor-pointer rounded bg-transparent" />
          </label>
          <div className="mt-2 border-t border-line pt-2">
            <div className="mb-1 text-[11px] text-mute">Opacity</div>
            <div className="flex items-center gap-2">
              <input type="range" aria-label={`${label} opacity`} min={Math.round(minOpacity * 100)} max={100} step={1} value={percent}
                onChange={(e) => applyOpacity(Number(e.target.value) / 100)}
                className="h-1.5 min-w-0 flex-1 cursor-pointer accent-[var(--accent)]" />
              <span className="flex items-center gap-0.5">
                <input type="number" aria-label={`${label} opacity percent`} min={Math.round(minOpacity * 100)} max={100} step={1} value={percent}
                  onChange={(e) => { if (e.target.value !== '') applyOpacity(Number(e.target.value) / 100); }}
                  className="field !h-7 !w-14 text-right" />
                <span className="text-[11px] text-mute">%</span>
              </span>
            </div>
          </div>
        </div>
      )}
    </span>
  );
}
