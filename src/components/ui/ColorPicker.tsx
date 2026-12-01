'use client';

import { useState } from 'react';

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
