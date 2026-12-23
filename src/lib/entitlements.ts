/** Limit keys mirror the plan_limits table. null means unlimited. */
export type LimitKey =
  | 'indicators_per_chart' | 'saved_layouts' | 'watchlists' | 'watchlist_symbols'
  | 'charts_per_layout' | 'alerts' | 'scripts' | 'ai_explanations_per_day';
export type Limits = Record<LimitKey, number | null>;

/** Applies to guests and until a signed-in user's plan has loaded. */
export const DEFAULT_LIMITS: Limits = {
  indicators_per_chart: 25,
  saved_layouts: 100,
  watchlists: 20,
  watchlist_symbols: 60,
  charts_per_layout: 8,
  alerts: 100,
  scripts: 50,
  ai_explanations_per_day: 20,
};

export function allows(limits: Limits, key: LimitKey, currentCount: number): boolean {
  const max = limits[key];
  return max === null || currentCount < max;
}

export function limitsFromRows(rows: Array<{ key: string; value: number | null }>): Limits {
  const out = { ...DEFAULT_LIMITS };
  for (const row of rows) {
    if (row.key in out) out[row.key as LimitKey] = row.value;
  }
  return out;
}
