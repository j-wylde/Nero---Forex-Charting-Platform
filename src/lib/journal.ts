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
  /** Replay session the trade was taken in. Manual entries and older practice trades have none. */
  session?: string;
  /** When the entry was first saved, in milliseconds. The journal lists newest first by this, not by trade date. */
  recordedAt?: number;
  /** Highest and lowest price reached while the trade was open; null when not known (e.g. after a rewind). */
  peak?: number | null;
  trough?: number | null;
  /** Replay bookkeeping so the trade can be rewound after its session is resumed: opened seen, closed seen, armed from. */
  seen?: [number, number | null, number];
}

/** Newest recorded first, whatever the date of the trade; entries without a record time keep their saved order. */
export const newestFirst = (entries: JournalEntry[]): JournalEntry[] =>
  entries.map((e, i) => [e, i] as const).sort(([a, i], [b, j]) => (b.recordedAt ?? 0) - (a.recordedAt ?? 0) || i - j).map(([e]) => e);

export const isClosed = (e: JournalEntry): e is JournalEntry & { exit: number } => e.exit !== null;

/** Price gain in the trade's favour. */
export const tradeMove = (e: JournalEntry, exit: number) => (exit - e.entry) * (e.side === 'long' ? 1 : -1);

/** Profit as a multiple of the initial risk; null without a stop. */
export function rMultiple(e: JournalEntry): number | null {
  if (e.exit === null || e.stop === null || e.stop === e.entry) return null;
  return tradeMove(e, e.exit) / Math.abs(e.entry - e.stop);
}

/** Profit or loss in the quote currency: the move in the trade's favour times its size; null while open. */
export const tradeProfit = (e: JournalEntry): number | null => (e.exit === null ? null : tradeMove(e, e.exit) * e.size);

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
  /** Money results, before costs, summed over closed trades in each trade's own quote currency. */
  netProfit: number;
  grossProfit: number;
  grossLoss: number;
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
  const profits = closed.map((e) => tradeProfit(e) ?? 0);
  return {
    trades: closed.length,
    open: entries.length - closed.length,
    wins,
    losses,
    winRate: closed.length ? (wins / closed.length) * 100 : null,
    totalR: sum(rs),
    averageR: rs.length ? sum(rs) / rs.length : null,
    profitFactorR: lost ? gained / lost : null,
    netProfit: sum(profits),
    grossProfit: sum(profits.filter((p) => p > 0)),
    grossLoss: -sum(profits.filter((p) => p < 0)),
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
  const header = ['symbol', 'side', 'opened_utc', 'closed_utc', 'entry', 'stop', 'target', 'exit', 'size', 'profit_loss', 'r_multiple', 'setup', 'notes', 'source'];
  const rows = entries.map((e) => [
    e.symbol, e.side, iso(e.openedAt), iso(e.closedAt), e.entry, e.stop, e.target, e.exit, e.size,
    tradeProfit(e)?.toFixed(2) ?? null, rMultiple(e)?.toFixed(2) ?? null, e.setup, e.notes, e.source,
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
      (e.session === undefined || typeof e.session === 'string') &&
      (e.recordedAt === undefined || Number.isFinite(e.recordedAt)) &&
      (e.peak === undefined || nullableNumber(e.peak)) && (e.trough === undefined || nullableNumber(e.trough)) &&
      (e.seen === undefined || (Array.isArray(e.seen) && e.seen.length === 3 && Number.isFinite(e.seen[0]) && nullableNumber(e.seen[1]) && Number.isFinite(e.seen[2]))) &&
      typeof e.setup === 'string' && typeof e.notes === 'string',
  );
}
