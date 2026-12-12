import { describe, expect, it } from 'vitest';
import { formatTick, formatTime } from '@/chart/format';
import { journalStats, journalToCsv, newestFirst, tradeProfit, type JournalEntry } from '@/lib/journal';
import { sanitizeReplaySave } from '@/lib/replay/save';
import { sanitizeSessions } from '@/lib/replay/sessions';
import { accountBalance, useReplay } from '@/store/replay';
import { sanitizePersisted, useWorkspace } from '@/store/workspace';

const utc = (y: number, m: number, d: number, h = 0) => Date.UTC(y, m - 1, d, h) / 1000;

describe('time labels use the weekday-first format', () => {
  it('intraday: weekday, date, month, year, two spaces, time', () => {
    expect(formatTime(utc(2026, 12, 11, 16), 'UTC', false)).toBe("Fri 11 Dec '26  16:00");
    expect(formatTime(utc(2026, 11, 3, 1), 'UTC', false)).toBe("Tue 3 Nov '26  01:00");
    expect(formatTime(utc(2026, 12, 11, 16) + 30, 'UTC', false, true)).toBe("Fri 11 Dec '26  16:00:30");
  });
  it('is the same format for old and recent bars', () => {
    expect(formatTime(utc(2024, 3, 4, 9), 'UTC', false)).toBe("Mon 4 Mar '24  09:00");
  });
  it('daily and above: weekday, date, month, year', () => {
    expect(formatTime(utc(2026, 9, 22, 0), 'UTC', true)).toBe("Tue 22 Sep '26");
  });
  it('daily bars opening the previous evening take the trading date', () => {
    expect(formatTime(utc(2026, 9, 21, 22), 'UTC', true)).toBe("Tue 22 Sep '26");
  });
  it('axis ticks keep their short form', () => {
    expect(formatTick(utc(2026, 12, 9, 0), 2, 'UTC', false)).toBe('9');
    expect(formatTick(utc(2026, 12, 9, 17), 3, 'UTC', false)).toBe('17:00');
  });
});

describe('journal profit and loss', () => {
  const entry = (patch: Partial<JournalEntry>): JournalEntry => ({
    id: 'j', symbol: 'EURUSD', side: 'long', openedAt: 0, closedAt: 60, entry: 100, stop: 90, target: null, exit: 120,
    size: 2, setup: '', notes: '', source: 'manual', ...patch,
  });
  it('is the move in the trade favour times its size', () => {
    expect(tradeProfit(entry({}))).toBe(40);
    expect(tradeProfit(entry({ side: 'short', exit: 80 }))).toBe(40);
    expect(tradeProfit(entry({ exit: 95 }))).toBe(-10);
    expect(tradeProfit(entry({ exit: null }))).toBeNull();
  });
  it('totals closed trades only', () => {
    const stats = journalStats([entry({}), entry({ exit: 95 }), entry({ exit: null })]);
    expect(stats).toMatchObject({ netProfit: 30, grossProfit: 40, grossLoss: 10 });
  });
  it('exports the profit with each trade', () => {
    const [header, row] = journalToCsv([entry({})]).split('\n');
    expect(header).toContain('profit_loss');
    expect(row.split(',')[header.split(',').indexOf('profit_loss')]).toBe('40.00');
  });
});

describe('replay sessions', () => {
  const save = { symbol: 'EURUSD', timeframe: '15m', now: utc(2026, 11, 4, 12), speed: 200, trades: [], orders: [], savedAt: 1 };
  const reset = () => {
    useReplay.getState().exit();
    useWorkspace.setState({ replaySessions: [], journal: [] });
  };
  const trade = (id: string, session: string, patch: Partial<JournalEntry> = {}): JournalEntry => ({
    id, symbol: useWorkspace.getState().chart.symbol, side: 'long', openedAt: 100, closedAt: 200, entry: 100, stop: 90, target: 120, exit: 110,
    size: 1, setup: '', notes: '', source: 'replay', session, ...patch,
  });

  it('reads the old single save as the first session and drops damaged saves', () => {
    expect(sanitizeReplaySave({ ...save, now: Number.NaN })).toBeNull();
    const [migrated] = sanitizeSessions(undefined, sanitizeReplaySave(save), 5000);
    expect(migrated).toMatchObject({ id: 'legacy-save', timeframe: '15m', now: save.now, capital: 5000 });
    expect(sanitizeSessions([{ id: 'x', symbol: 'NOPE' }, null, 7])).toEqual([]);
  });

  it('keeps many sessions, also several on one market, each with its own title', () => {
    reset();
    useWorkspace.getState().setSymbol('EURUSD');
    useWorkspace.getState().setTimeframe('15m');
    useReplay.getState().pick();
    useReplay.getState().setTitle('March run');
    useReplay.getState().start(utc(2026, 3, 2, 9));
    const first = useReplay.getState().sessionId!;
    useReplay.getState().pick();
    useReplay.getState().start(utc(2026, 6, 1, 9));
    const second = useReplay.getState().sessionId!;
    useReplay.getState().exit();
    const list = useWorkspace.getState().replaySessions;
    expect(list.map((x) => x.id).sort()).toEqual([first, second].sort());
    expect(list.find((x) => x.id === first)?.title).toBe('March run');
    expect(list.find((x) => x.id === second)?.title).toMatch(/EURUSD · 01 Jun 26/);
  });

  it('brings its own trades back on resume and keeps journals apart', () => {
    reset();
    useWorkspace.getState().setSymbol('EURUSD');
    useReplay.getState().pick();
    useReplay.getState().start(utc(2026, 3, 2, 9));
    const a = useReplay.getState().sessionId!;
    useWorkspace.getState().saveJournal(trade('t1', a));
    useReplay.getState().pick();
    useReplay.getState().start(utc(2026, 6, 1, 9));
    const b = useReplay.getState().sessionId!;
    expect(useReplay.getState().closed).toHaveLength(0);
    useWorkspace.getState().saveJournal(trade('t2', b));
    useReplay.getState().exit();

    useWorkspace.getState().setSymbol('GBPUSD');
    expect(useReplay.getState().resume(a)).toBe(true);
    expect(useReplay.getState()).toMatchObject({ status: 'on', sessionId: a, now: utc(2026, 3, 2, 9), playing: false });
    expect(useReplay.getState().closed.map((t) => t.id)).toEqual(['t1']);
    expect(useWorkspace.getState().chart.symbol).toBe(useWorkspace.getState().replaySessions.find((x) => x.id === a)?.symbol);
    expect(accountBalance()).toBe(10_000 + 10);
    useReplay.getState().exit();
  });

  it('deleting a session deletes its trades and nothing else', () => {
    reset();
    useWorkspace.setState({ journal: [trade('keep', 'other'), trade('drop', 'gone')] });
    useWorkspace.getState().deleteReplaySession('gone');
    expect(useWorkspace.getState().journal.map((e) => e.id)).toEqual(['keep']);
  });

  it('cannot resume a session that does not exist', () => {
    reset();
    expect(useReplay.getState().resume('nope')).toBe(false);
  });
});

describe('journal order', () => {
  it('lists the entry saved last first, whatever the trade date', () => {
    useWorkspace.setState({ journal: [] });
    const base = { symbol: useWorkspace.getState().chart.symbol, side: 'long' as const, closedAt: null, entry: 1, stop: null, target: null, exit: null, size: 1, setup: '', notes: '', source: 'manual' as const };
    useWorkspace.getState().saveJournal({ ...base, id: 'recent', openedAt: 5000 });
    useWorkspace.getState().saveJournal({ ...base, id: 'march', openedAt: 1000 });
    const ids = newestFirst(useWorkspace.getState().journal).map((e) => e.id);
    expect(ids[0]).toBe('march');
  });
});

describe('workspace preferences added with these fixes', () => {
  it('defaults the favourites toolbar to floating and keeps a docked choice', () => {
    expect(sanitizePersisted({}).favoriteDock).toBe('float');
    expect(sanitizePersisted({ favoriteDock: 'header' }).favoriteDock).toBe('header');
    expect(sanitizePersisted({ favoriteDock: 'elsewhere' as never }).favoriteDock).toBe('float');
  });
  it('shows the bid and ask boxes unless switched off', () => {
    expect(sanitizePersisted({}).chart.settings.bidAskBox).toBe(true);
  });
});
