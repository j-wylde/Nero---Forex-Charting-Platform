'use client';

import { ruleFor, VISIBILITY_UNITS, type Visibility, type VisibilityRule, type VisibilityUnit } from '@/lib/drawings/visibility';
import { RangeSlider } from '@/components/ui/RangeSlider';

/** Chooses the intervals a drawing shows on. */
export function VisibilityTab({ value, onChange }: { value: Visibility | undefined; onChange: (next: Visibility) => void }) {
  const set = (unit: VisibilityUnit, patch: Partial<VisibilityRule>) =>
    onChange({ ...value, [unit]: { ...ruleFor(value, unit), ...patch } });

  return (
    <div className="flex flex-col gap-2">
      <p className="text-[11px] text-mute">Show this drawing only on the intervals ticked here.</p>
      {VISIBILITY_UNITS.map(({ unit, label, limit }) => {
        const rule = ruleFor(value, unit);
        const bound = (which: 'min' | 'max') => (
          <input type="number" min={1} max={limit} aria-label={`${label} ${which === 'min' ? 'minimum' : 'maximum'}`} disabled={!rule.on}
            className="field !h-8 !w-16 shrink-0 text-center disabled:opacity-40"
            key={rule[which]} defaultValue={rule[which]}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            onBlur={(e) => {
              // The other end stays put; this one stops when it reaches it.
              const typed = Math.min(limit, Math.max(1, Math.round(Number(e.target.value)) || rule[which]));
              const next = which === 'min' ? Math.min(typed, rule.max) : Math.max(typed, rule.min);
              e.target.value = String(next);
              if (next !== rule[which]) set(unit, { [which]: next });
            }} />
        );
        return (
          <div key={unit} role="group" aria-label={label} className="flex min-h-9 items-center gap-2">
            <label className="flex w-[5.75rem] shrink-0 items-center gap-2">
              <input type="checkbox" className="size-4 accent-(--accent)" checked={rule.on} onChange={(e) => set(unit, { on: e.target.checked })} />
              {label}
            </label>
            {bound('min')}
            <RangeSlider label={label} min={rule.min} max={rule.max} limit={limit} disabled={!rule.on} onChange={(min, max) => set(unit, { min, max })} />
            {bound('max')}
          </div>
        );
      })}
      <label className="flex min-h-9 items-center gap-2">
        <input type="checkbox" className="size-4 accent-(--accent)" checked={value?.ranges !== false}
          onChange={(e) => onChange({ ...value, ranges: e.target.checked })} />
        Range charts
      </label>
    </div>
  );
}
