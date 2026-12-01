import type { ChartType } from '@/lib/charttypes/transforms';
import type { Timeframe, TimeUnit } from '@/lib/market/timeframes';

/** Interval families a drawing can be limited to. */
export type VisibilityUnit = 'seconds' | 'minutes' | 'hours' | 'days' | 'weeks' | 'months';

export interface VisibilityRule {
  on: boolean;
  min: number;
  max: number;
}

/** Only what differs from "shown everywhere" needs to be stored. */
export type Visibility = Partial<Record<VisibilityUnit, VisibilityRule>> & { ranges?: boolean };

export const VISIBILITY_UNITS: Array<{ unit: VisibilityUnit; label: string; limit: number }> = [
  { unit: 'seconds', label: 'Seconds', limit: 59 },
  { unit: 'minutes', label: 'Minutes', limit: 59 },
  { unit: 'hours', label: 'Hours', limit: 24 },
  { unit: 'days', label: 'Days', limit: 366 },
  { unit: 'weeks', label: 'Weeks', limit: 52 },
  { unit: 'months', label: 'Months', limit: 12 },
];

const BY_TIMEFRAME: Record<TimeUnit, VisibilityUnit> = { s: 'seconds', m: 'minutes', h: 'hours', D: 'days', W: 'weeks', M: 'months' };

const limitOf = (unit: VisibilityUnit) => VISIBILITY_UNITS.find((u) => u.unit === unit)!.limit;

/** The rule for one family, repaired if the saved one is incomplete or out of bounds. */
export function ruleFor(visibility: Visibility | undefined, unit: VisibilityUnit): VisibilityRule {
  const limit = limitOf(unit);
  const saved = visibility?.[unit];
  const clamp = (value: unknown, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) ? Math.min(limit, Math.max(1, Math.round(value))) : fallback;
  const min = clamp(saved?.min, 1);
  return { on: saved?.on !== false, min, max: Math.max(min, clamp(saved?.max, limit)) };
}

/**
 * Whether a drawing shows on this chart. Range charts have their own switch.
 * An interval longer than a family's last step (90 minutes, say) counts as that step.
 */
export function visibleOn(visibility: Visibility | undefined, timeframe: Timeframe, chartType: ChartType): boolean {
  if (!visibility) return true;
  if (chartType === 'range') return visibility.ranges !== false;
  const unit = BY_TIMEFRAME[timeframe.unit];
  const rule = ruleFor(visibility, unit);
  const count = Math.min(timeframe.count, limitOf(unit));
  return rule.on && count >= rule.min && count <= rule.max;
}
