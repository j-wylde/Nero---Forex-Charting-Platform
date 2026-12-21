import { tradeMove, type JournalEntry } from '@/lib/journal';
import { findSymbol } from '@/lib/market/symbols';
import { parseTimeframe } from '@/lib/market/timeframes';
import { MAX_ORDERS, type PracticeOrder, type PracticeTrade } from '@/lib/trading/practice';
import { finite, isOrder, isTrade, type ReplaySave } from './save';

/**
 * A replay session: one titled run of practice on one market, from one start date.
 * The user keeps as many as they like and resumes any of them. A session holds only
 * its position in time and its open trade and pending orders. Its closed trades live
 * in the journal, tagged with the session id, so the preferences row stays small.
 */
export interface ReplaySession {
  id: string;
  title: string;
  symbol: string;
  timeframe: string;
  /** Replay time the session was first started at, UTC seconds. */
  startedAt: number;
  /** Replay time it was last left at, UTC seconds. */
  now: number;
  /** Milliseconds between bars while playing. */
  speed: number;
  /** Starting balance of the practice account of this session. */
  capital: number;
  /** Only closed trades saved at or after this time (ms) count towards the balance. */
  since: number;
  /** Pending orders cancelled before they filled: opportunities seen and not taken. */
  missed: number;
  /** The trade still open when it was left, if any. */
  position: PracticeTrade | null;
  orders: PracticeOrder[];
  createdAt: number;
  updatedAt: number;
}

export const MAX_SESSIONS = 100;
export const MAX_TITLE = 80;

const DAY_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "US30 · 03 Mar 26": the market and the date the replay starts at. */
export function defaultTitle(market: string, startedAt: number): string {
  const d = new Date(startedAt * 1000);
  const name = market.includes(':') ? market.slice(market.indexOf(':') + 1) : market;
  return `${name} · ${String(d.getUTCDate()).padStart(2, '0')} ${DAY_MONTHS[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`;
}

export const cleanTitle = (title: string, fallback: string) => title.trim().replace(/\s+/g, ' ').slice(0, MAX_TITLE) || fallback;

/** Realised profit of one session: its closed trades in the journal since the last account reset. */
export function sessionProfit(journal: JournalEntry[], session: Pick<ReplaySession, 'id' | 'since'>): number {
  let sum = 0;
  for (const e of journal) {
    if (e.session === session.id && e.exit !== null && (e.recordedAt ?? 0) >= session.since) sum += tradeMove(e, e.exit) * e.size;
  }
  return sum;
}

export const sessionTrades = (journal: JournalEntry[], id: string) => journal.filter((e) => e.session === id);

function sanitizeSession(value: unknown): ReplaySession | null {
  const s = value as ReplaySession | null | undefined;
  if (!s || typeof s !== 'object' || typeof s.id !== 'string' || !s.id) return null;
  if (!findSymbol(s.symbol) || !parseTimeframe(s.timeframe) || !finite(s.now) || s.now <= 0) return null;
  const position = isTrade(s.position) && s.position.exit === null ? s.position : null;
  return {
    id: s.id,
    title: cleanTitle(typeof s.title === 'string' ? s.title : '', defaultTitle(s.symbol, s.startedAt)),
    symbol: s.symbol,
    timeframe: s.timeframe,
    startedAt: finite(s.startedAt) && s.startedAt > 0 ? s.startedAt : s.now,
    now: s.now,
    speed: finite(s.speed) && s.speed > 0 ? s.speed : 400,
    capital: finite(s.capital) && s.capital > 0 ? s.capital : 10_000,
    since: finite(s.since) && s.since >= 0 ? s.since : 0,
    missed: finite(s.missed) && s.missed >= 0 ? Math.floor(s.missed) : 0,
    position,
    orders: Array.isArray(s.orders) ? s.orders.filter(isOrder).slice(0, MAX_ORDERS) : [],
    createdAt: finite(s.createdAt) ? s.createdAt : 0,
    updatedAt: finite(s.updatedAt) ? s.updatedAt : 0,
  };
}

/** Reads saved sessions back, newest first; anything damaged is dropped, never half restored. */
export function sanitizeSessions(value: unknown, legacy?: ReplaySave | null, capital = 10_000): ReplaySession[] {
  const list = Array.isArray(value) ? value.flatMap((v) => sanitizeSession(v) ?? []) : [];
  if (legacy) {
    // The single saved replay of earlier versions becomes the first session. Its closed trades stay in the journal untagged.
    const migrated = sanitizeSession({
      id: 'legacy-save', title: '', symbol: legacy.symbol, timeframe: legacy.timeframe, startedAt: legacy.now, now: legacy.now,
      speed: legacy.speed, capital, since: 0, missed: 0, position: legacy.trades.find((t) => t.exit === null) ?? null,
      orders: legacy.orders, createdAt: legacy.savedAt, updatedAt: legacy.savedAt,
    });
    if (migrated && !list.some((s) => s.id === migrated.id)) list.push(migrated);
  }
  const seen = new Set<string>();
  return list
    .filter((s) => (seen.has(s.id) ? false : (seen.add(s.id), true)))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_SESSIONS);
}
