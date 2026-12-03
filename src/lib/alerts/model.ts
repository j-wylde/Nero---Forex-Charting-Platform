import { findSymbol } from '@/lib/market/symbols';
import { parseTimeframe } from '@/lib/market/timeframes';

export type CompareOp = 'cross' | 'cross_up' | 'cross_down' | 'above' | 'below';

export const OP_LABELS: Record<CompareOp, string> = {
  cross: 'crossing',
  cross_up: 'crossing up',
  cross_down: 'crossing down',
  above: 'greater than',
  below: 'less than',
};

export type Condition =
  | { kind: 'price'; op: CompareOp; value: number }
  /** Close has moved at least this percentage over the last `bars` bars. */
  | { kind: 'percent'; direction: 'up' | 'down' | 'either'; percent: number; bars: number }
  | { kind: 'indicator'; indicator: string; params: Record<string, number | string>; plot: string; op: CompareOp; value: number }
  /** Price against a trend line, ray, extended or horizontal line. */
  | { kind: 'drawing'; drawingId: string; op: CompareOp }
  /** An alertcondition() declared by a saved script, run with these inputs. */
  | { kind: 'script'; scriptId: string; title: string; inputs?: Record<string, number | string | boolean> };

export type Frequency = 'once' | 'once_per_bar' | 'once_per_close' | 'every';

export const FREQUENCY_LABELS: Record<Frequency, string> = {
  once: 'Only once',
  once_per_bar: 'Once per bar',
  once_per_close: 'Once per bar close',
  every: 'Every time (at most once a minute)',
};

export type AlertStatus = 'active' | 'paused' | 'triggered' | 'expired';

export interface AlertNotify {
  popup: boolean;
  browser: boolean;
  sound: boolean;
  webhookUrl: string;
  /** Where to email a fired alert; empty for none. Absent on alerts saved before email existed. */
  email?: string;
}

export interface Alert {
  id: string;
  symbol: string;
  timeframe: string;
  condition: Condition;
  frequency: Frequency;
  message: string;
  notify: AlertNotify;
  status: AlertStatus;
  createdAt: number;
  /** Milliseconds; null never expires. */
  expiresAt: number | null;
  lastFiredAt: number | null;
  /** Bar time of the last firing, so per-bar alerts fire once. */
  lastFiredBar: number | null;
}

export interface AlertEvent {
  id: string;
  alertId: string;
  symbol: string;
  message: string;
  price: number;
  at: number;
}

export const MAX_ALERT_LOG = 300;
export const DEFAULT_NOTIFY: AlertNotify = { popup: true, browser: false, sound: true, webhookUrl: '', email: '' };

/** Price alerts still being watched on a symbol, for drawing them on its charts. */
export function priceAlertMarks(alerts: Alert[], symbol: string, now: number): Array<{ id: string; price: number }> {
  return alerts.flatMap((a) =>
    a.symbol === symbol && a.status === 'active' && a.condition.kind === 'price' &&
    (a.expiresAt === null || a.expiresAt > now)
      ? [{ id: a.id, price: a.condition.value }]
      : []);
}

const OPS = new Set(Object.keys(OP_LABELS));
const finite = (v: unknown) => typeof v === 'number' && Number.isFinite(v);

function isCondition(c: Condition | undefined): boolean {
  if (!c) return false;
  switch (c.kind) {
    case 'price': return OPS.has(c.op) && finite(c.value);
    case 'percent': return finite(c.percent) && finite(c.bars);
    case 'indicator': return OPS.has(c.op) && finite(c.value) && typeof c.indicator === 'string' && typeof c.plot === 'string';
    case 'drawing': return OPS.has(c.op) && typeof c.drawingId === 'string';
    case 'script': return typeof c.scriptId === 'string' && typeof c.title === 'string';
    default: return false;
  }
}

export function isAlert(value: unknown): value is Alert {
  const a = value as Alert;
  return Boolean(
    a && typeof a.id === 'string' && findSymbol(a.symbol) && parseTimeframe(a.timeframe) &&
      a.frequency in FREQUENCY_LABELS && typeof a.message === 'string' && a.notify && isCondition(a.condition),
  );
}
