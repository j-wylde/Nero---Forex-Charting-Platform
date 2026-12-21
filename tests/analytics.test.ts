import { describe, expect, it } from 'vitest';
import { analyzeTrades, boxStats, calendarMonth, pnlByTimeOfDay, sessionOf, streakLengths } from '@/lib/analytics/sessionStats';
import { runMonteCarlo } from '@/lib/analytics/monteCarlo';
import type { JournalEntry } from '@/lib/journal';
import { fromEntry, rewindLedger, settleLedger, toEntry } from '@/lib/trading/practice';
import type { PracticeOrder } from '@/lib/trading/practice';

const utc = (y: number, m: number, d: number, h = 0) => Date.UTC(y, m - 1, d, h) / 1000;
const entry = (id: string, patch: Partial<JournalEntry>): JournalEntry => ({
  id, symbol: 'DERIV:EURUSD', side: 'long', openedAt: utc(2026, 3, 2, 8), closedAt: utc(2026, 3, 2, 9), entry: 100, stop: 90, target: 120, exit: 110,
  size: 1, setup: '', notes: '', source: 'replay', peak: 115, trough: 97, ...patch,
});

describe('trade analytics', () => {
  const trades = [
    entry('a', {}),
    entry('b', { openedAt: utc(2026, 3, 3, 13), closedAt: utc(2026, 3, 3, 14), exit: 95, peak: 101, trough: 94 }),
    entry('c', { openedAt: utc(2026, 4, 6, 2), closedAt: utc(2026, 4, 6, 3), exit: 105, peak: null, trough: null }),
  ];
  const a = analyzeTrades({ entries: trades, capital: 1000, missed: 2 });

  it('summarises overview, winners and losers', () => {
    expect(a.overview).toMatchObject({ total: 3, missed: 2, netProfit: 10 });
    expect(a.overview.winRate).toBeCloseTo(66.67, 1);
    expect(a.overview.avgPlannedRr).toBe(2);
    expect(a.winners.count).toBe(2);
    expect(a.losers).toMatchObject({ count: 1, maxStreak: 1 });
  });
  it('measures percent against the balance before each trade', () => {
    expect(a.trades[0].percent).toBeCloseTo(1, 5);
    expect(a.trades[1].percent).toBeCloseTo((-5 / 1010) * 100, 5);
  });
  it('splits by session in UTC', () => {
    expect(sessionOf(utc(2026, 3, 2, 8))).toBe('ldn');
    expect(sessionOf(utc(2026, 3, 2, 13))).toBe('ny');
    expect(sessionOf(utc(2026, 3, 2, 2))).toBe('other');
    expect(a.sessions.ldn.trades).toBe(1);
  });
  it('uses excursions only where the range was followed', () => {
    expect(a.drawdown?.count).toBe(2);
    expect(a.potentialProfit?.max).toBeCloseTo(15, 5);
    expect(a.profitableRr?.max).toBeCloseTo(1.5, 5);
  });
  it('builds calendar, months and time buckets', () => {
    expect(a.years[0].months[2]?.trades).toBe(2);
    expect(a.years[0].months[3]?.trades).toBe(1);
    const cal = calendarMonth(a.daily, 2026, 3).flat().find((c) => c.key === '2026-03-02');
    expect(cal?.stat?.trades).toBe(1);
    expect(pnlByTimeOfDay(a.trades, 60).find((b) => b.start === 480)?.profit).toBe(10);
  });
  it('handles no trades', () => {
    expect(analyzeTrades({ entries: [], capital: 1000 }).empty).toBe(true);
    expect(boxStats([])).toBeNull();
    expect(streakLengths([1, 1, -1, 1], 1)).toEqual([2, 1]);
  });
});

describe('price range of a practice trade', () => {
  const order: PracticeOrder = { id: 'o', symbol: 'S', side: 'long', size: 1, kind: 'limit', price: 100, stop: 90, target: 130, placedAt: 0 };
  const bar = (time: number, open: number, high: number, low: number, close: number) => ({ time, open, high, low, close, volume: 0 });
  it('records the highest and lowest price while open and keeps it through a journal round trip', () => {
    const filled = settleLedger({ trades: [], orders: [order] }, 'S', [bar(60, 101, 102, 99, 101)], 60, 0);
    const next = settleLedger(filled, 'S', [bar(120, 101, 112, 96, 110), bar(180, 110, 131, 108, 130)], 60, 0);
    expect(next.closed[0]).toMatchObject({ peak: 131, trough: 96, exit: 130 });
    const back = fromEntry(toEntry(next.closed[0]));
    expect(back).toMatchObject({ openedSeen: next.closed[0].openedSeen, closedSeen: next.closed[0].closedSeen, peak: 131 });
  });
  it('forgets the range when time is rewound into a trade', () => {
    const filled = settleLedger({ trades: [], orders: [order] }, 'S', [bar(60, 101, 102, 99, 101)], 60, 0);
    const wider = settleLedger(filled, 'S', [bar(120, 101, 112, 96, 110)], 60, 0);
    const back = rewindLedger(wider, 120);
    expect(back.trades[0]).toMatchObject({ peak: null, trough: null });
  });
});

describe('monte carlo', () => {
  const input = { simulations: 20, tradesPerSim: 50, startBalance: 1000, winRate: 55, avgGain: 2, avgLoss: 1, seed: 3 };
  it('is repeatable for the same seed', () => {
    expect(runMonteCarlo(input).avgFinal).toBe(runMonteCarlo(input).avgFinal);
    expect(runMonteCarlo({ ...input, seed: 4 }).avgFinal).not.toBe(runMonteCarlo(input).avgFinal);
  });
  it('follows the inputs', () => {
    const r = runMonteCarlo(input);
    expect(r.paths).toHaveLength(20);
    expect(r.paths[0].values).toHaveLength(51);
    expect(r.avgRr).toBe(2);
    expect(r.minFinal).toBeLessThanOrEqual(r.medianFinal);
    expect(runMonteCarlo({ ...input, winRate: 100 }).minFinal).toBeCloseTo(1000 * 1.02 ** 50, 4);
    expect(runMonteCarlo({ ...input, winRate: 0 }).maxLossStreak).toBe(50);
  });
  it('limits absurd inputs', () => {
    expect(runMonteCarlo({ ...input, simulations: 1e9, tradesPerSim: 1e9 }).paths.length).toBe(500);
  });
});
