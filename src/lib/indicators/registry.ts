import { uid } from '@/lib/uid';
import { CORE_INDICATORS } from './definitions';
import { PRICE_ACTION_INDICATORS } from './priceAction';
import type { IndicatorDef, IndicatorInstance, Params } from './types';

export const INDICATORS: readonly IndicatorDef[] = [
  ...CORE_INDICATORS,
  ...PRICE_ACTION_INDICATORS.map((d) => ({ ...d, timeBased: true })),
];

/** Lower ranks match better: exact name, then prefix, then word start. */
function matchRank(def: IndicatorDef, q: string): number {
  const names = [def.name.toLowerCase(), def.short.toLowerCase()];
  if (names.includes(q)) return 0;
  if (names.some((n) => n.startsWith(q))) return 1;
  if (names.some((n) => n.split(/[^a-z0-9%]+/).some((word) => word.startsWith(q)))) return 2;
  return `${names.join(' ')} ${def.category.toLowerCase()}`.includes(q) ? 3 : -1;
}

export function searchIndicators(query: string): readonly IndicatorDef[] {
  const q = query.trim().toLowerCase();
  if (!q) return INDICATORS;
  return INDICATORS.map((def) => ({ def, rank: matchRank(def, q) }))
    .filter((m) => m.rank >= 0)
    .sort((a, b) => a.rank - b.rank)
    .map((m) => m.def);
}

const BY_ID = new Map(INDICATORS.map((d) => [d.id, d]));

export const getIndicator = (id: string) => BY_ID.get(id);

export function defaultParams(def: IndicatorDef): Params {
  return Object.fromEntries(def.inputs.map((i) => [i.key, i.default]));
}

/** Fills missing values and clamps numbers, so saved data cannot break maths. */
export function sanitizeParams(def: IndicatorDef, params: Params): Params {
  return Object.fromEntries(
    def.inputs.map((input) => {
      const raw = params[input.key];
      if (input.type === 'int' || input.type === 'float') {
        let value = typeof raw === 'number' && Number.isFinite(raw) ? raw : input.default;
        value = Math.min(input.max, Math.max(input.min, value));
        return [input.key, input.type === 'int' ? Math.round(value) : value];
      }
      if (input.type === 'bool') return [input.key, typeof raw === 'boolean' ? raw : input.default];
      return [input.key, typeof raw === 'string' ? raw : input.default];
    }),
  );
}

export function createInstance(type: string): IndicatorInstance {
  const def = getIndicator(type);
  if (!def) throw new Error(`Unknown indicator: ${type}`);
  return { uid: uid(), type, params: defaultParams(def), styles: {}, hidden: false };
}

export function instanceLabel(instance: IndicatorInstance): string {
  const def = getIndicator(instance.type);
  if (!def) return instance.type;
  const values = def.inputs
    .filter((i) => i.type === 'int' || i.type === 'float')
    .filter((i) => i.key !== 'max')
    .map((i) => instance.params[i.key]);
  return values.length ? `${def.short} ${values.join(' ')}` : def.short;
}
