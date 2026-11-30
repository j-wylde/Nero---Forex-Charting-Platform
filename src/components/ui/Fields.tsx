'use client';

import type { ReactNode } from 'react';

/** A labelled settings row. */
export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex min-h-9 items-center justify-between gap-3">
      <span>{label}</span>
      <span className="flex items-center gap-2">{children}</span>
    </label>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <input type="checkbox" aria-label={label} checked={checked} onChange={(e) => onChange(e.target.checked)}
      className="size-4 accent-[var(--accent)]" />
  );
}

export function ColorInput({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <input type="color" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}
      className="h-7 w-9 cursor-pointer rounded bg-transparent" />
  );
}

export function Select<T extends string | number>({ value, options, onChange, label, className = '' }: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <select aria-label={label} className={`field !h-8 ${className || '!w-40'}`} value={value}
      onChange={(e) => onChange((typeof value === 'number' ? Number(e.target.value) : e.target.value) as T)}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}
