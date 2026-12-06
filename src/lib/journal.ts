import { findSymbol } from '@/lib/market/symbols';

export interface JournalEntry {
  id: string;
  symbol: string;
  side: 'long' | 'short';
  /** UTC seconds. */
  openedAt: number;
  closedAt: number | null;
  entry: number;
  stop: number | null;
  target: number | null;
  exit: number | null;
  /** Units of the base asset. */
  size: number;
  setup: string;
  notes: string;
  source: 'manual' | 'replay';
  /** Practice account the trade belongs to; resetting the account starts a new one. */
  epoch?: number;
}

export const isClosed = (e: JournalEntry): e is JournalEntry & { exit: number } => e.exit !== null;

/** Price gain in the trade's favour. */
export const tradeMove = (e: JournalEntry, exit: number) => (exit - e.entry) * (e.side === 'long' ? 1 : -1);

/** Profit as a multiple of the initial risk; null without a stop. */
export function rMultiple(e: JournalEntry): number | null {
  if (e.exit === null || e.stop === null || e.stop === e.entry) return null;
  return tradeMove(e, e.exit) / Math.abs(e.entry - e.stop);
}

export interface JournalStats {
  trades: number;
  open: number;
  wins: number;
  losses: number;
  winRate: number | null;
  /** Sum of R over trades that had a stop. */
  totalR: number;
  averageR: number | null;
  profitFactorR: number | null;
}

/** Results are counted in R so different markets and sizes can be compared. */
export function journalStats(entries: JournalEntry[]): JournalStats {
  const closed = entries.filter(isClosed);
  const wins = closed.filter((e) => tradeMove(e, e.exit) > 0).length;
  const losses = closed.filter((e) => tradeMove(e, e.exit) < 0).length;
  const rs = closed.map(rMultiple).filter((r): r is number => r !== null);
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
  const gained = sum(rs.filter((r) => r > 0));
  const lost = -sum(rs.filter((r) => r < 0));
  return {
    trades: closed.length,
    open: entries.length - closed.length,
    wins,
    losses,
    winRate: closed.length ? (wins / closed.length) * 100 : null,
    totalR: sum(rs),
    averageR: rs.length ? sum(rs) / rs.length : null,
    profitFactorR: lost ? gained / lost : null,
  };
}

export function journalToCsv(entries: JournalEntry[]): string {
  const cell = (v: string | number | null) => {
    let text = v === null ? '' : String(v);
    // Stops spreadsheet apps treating typed notes as formulas.
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const iso = (t: number | null) => (t === null ? null : new Date(t * 1000).toISOString());
  const header = ['symbol', 'side', 'opened_utc', 'closed_utc', 'entry', 'stop', 'target', 'exit', 'size', 'r_multiple', 'setup', 'notes', 'source'];
  const rows = entries.map((e) => [
    e.symbol, e.side, iso(e.openedAt), iso(e.closedAt), e.entry, e.stop, e.target, e.exit, e.size,
    rMultiple(e)?.toFixed(2) ?? null, e.setup, e.notes, e.source,
  ]);
  return [header, ...rows].map((r) => r.map(cell).join(',')).join('\n');
}

const nullableNumber = (v: unknown) => v === null || (typeof v === 'number' && Number.isFinite(v));

export function isJournalEntry(value: unknown): value is JournalEntry {
  const e = value as JournalEntry;
  return Boolean(
    e && typeof e.id === 'string' && findSymbol(e.symbol) && (e.side === 'long' || e.side === 'short') &&
      Number.isFinite(e.openedAt) && Number.isFinite(e.entry) && Number.isFinite(e.size) &&
      [e.closedAt, e.stop, e.target, e.exit].every(nullableNumber) &&
      (e.epoch === undefined || Number.isFinite(e.epoch)) &&
      typeof e.setup === 'string' && typeof e.notes === 'string',
  );
}
