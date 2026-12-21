import { isJournalEntry } from '@/lib/journal';
import { findSymbol } from '@/lib/market/symbols';
import { parseTimeframe } from '@/lib/market/timeframes';
import { MAX_ORDERS, type PracticeOrder, type PracticeTrade } from '@/lib/trading/practice';

/** A replay put away to be continued later: where it was, and what the practice account was doing. */
export interface ReplaySave {
  symbol: string;
  timeframe: string;
  /** Replay time in UTC seconds. */
  now: number;
  /** Milliseconds between bars while playing. */
  speed: number;
  /** Trades of the session, newest first. Closed ones are also in the journal. */
  trades: PracticeTrade[];
  orders: PracticeOrder[];
  /** When it was saved, in milliseconds. */
  savedAt: number;
}

const MAX_TRADES = 500;
export const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
export const nullable = (v: unknown) => v === null || finite(v);

export function isTrade(value: unknown): value is PracticeTrade {
  const t = value as PracticeTrade;
  return isJournalEntry(t) && finite(t.openedSeen) && finite(t.armedFrom) && nullable(t.closedSeen);
}

export function isOrder(value: unknown): value is PracticeOrder {
  const o = value as PracticeOrder;
  return Boolean(
    o && typeof o.id === 'string' && findSymbol(o.symbol) && (o.side === 'long' || o.side === 'short') &&
      (o.kind === 'limit' || o.kind === 'stop') && finite(o.price) && finite(o.size) && o.size > 0 &&
      nullable(o.stop) && nullable(o.target) && finite(o.placedAt),
  );
}

/** Reads a saved replay back from storage; anything damaged is dropped rather than half restored. */
export function sanitizeReplaySave(value: unknown): ReplaySave | null {
  const s = value as ReplaySave | null | undefined;
  if (!s || typeof s !== 'object' || !findSymbol(s.symbol) || !parseTimeframe(s.timeframe) || !finite(s.now) || s.now <= 0) return null;
  const list = <T,>(v: unknown, ok: (x: unknown) => x is T, max: number): T[] => (Array.isArray(v) ? v.filter(ok).slice(0, max) : []);
  return {
    symbol: s.symbol,
    timeframe: s.timeframe,
    now: s.now,
    speed: finite(s.speed) && s.speed > 0 ? s.speed : 400,
    trades: list(s.trades, isTrade, MAX_TRADES),
    orders: list(s.orders, isOrder, MAX_ORDERS),
    savedAt: finite(s.savedAt) ? s.savedAt : 0,
  };
}
