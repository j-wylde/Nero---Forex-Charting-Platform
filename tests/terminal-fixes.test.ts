import { describe, expect, it } from 'vitest';
import { formatTick, formatTime, inCurrentWeek } from '@/chart/format';
import { journalStats, journalToCsv, tradeProfit, type JournalEntry } from '@/lib/journal';
import { sanitizeReplaySave } from '@/lib/replay/save';
import { useReplay } from '@/store/replay';
import { sanitizePersisted, useWorkspace } from '@/store/workspace';

const utc = (y: number, m: number, d: number, h = 0) => Date.UTC(y, m - 1, d, h) / 1000;
/** Friday 11 December 2026, midday. */
const NOW = utc(2026, 12, 11, 12);

describe('time labels name the weekday in the current week', () => {
  it('shows the weekday and time for bars of this week', () => {
    expect(formatTime(utc(2026, 12, 9, 17), 'UTC', false, false, NOW)).toBe('Wed, 17:00');
    expect(formatTime(utc(2026, 12, 7, 0), 'UTC', false, false, NOW)).toBe('Mon, 00:00');
  });
  it('treats Monday to Sunday as one week', () => {
    expect(inCurrentWeek(utc(2026, 12, 13, 23), 'UTC', NOW)).toBe(true);
    expect(inCurrentWeek(utc(2026, 12, 6, 23), 'UTC', NOW)).toBe(false);
    expect(inCurrentWeek(utc(2026, 12, 14, 0), 'UTC', NOW)).toBe(false);
  });
  it('keeps the date for older weeks', () => {
    expect(formatTime(utc(2026, 11, 3, 1), 'UTC', false, false, NOW)).toBe('03 Nov, 01:00');
  });
  it('follows a replay clock instead of today', () => {
    const replayNow = utc(2026, 11, 4, 12);
    expect(formatTime(utc(2026, 11, 3, 1), 'UTC', false, false, replayNow)).toBe('Tue, 01:00');
    expect(formatTime(utc(2026, 12, 9, 17), 'UTC', false, false, replayNow)).toBe('09 Dec, 17:00');
  });
  it('leaves daily bars on their date', () => {
    expect(formatTime(utc(2026, 12, 9, 0), 'UTC', true, false, NOW)).toMatch(/Dec/);
  });
  it('uses the weekday on day tick marks of the current week only', () => {
    expect(formatTick(utc(2026, 12, 9, 0), 2, 'UTC', false, NOW)).toBe('Wed');
    expect(formatTick(utc(2026, 11, 3, 0), 2, 'UTC', false, NOW)).toBe('3');
    expect(formatTick(utc(2026, 12, 9, 17), 3, 'UTC', false, NOW)).toBe('17:00');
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

describe('saved replay', () => {
  const save = { symbol: 'EURUSD', timeframe: '15m', now: utc(2026, 11, 4, 12), speed: 200, trades: [], orders: [], savedAt: 1 };
  it('is read back from storage, and damaged saves are dropped', () => {
    expect(sanitizeReplaySave(save)).toEqual(save);
    expect(sanitizeReplaySave(null)).toBeNull();
    expect(sanitizeReplaySave({ ...save, symbol: 'NOPE' })).toBeNull();
    expect(sanitizeReplaySave({ ...save, timeframe: 'x' })).toBeNull();
    expect(sanitizeReplaySave({ ...save, now: Number.NaN })).toBeNull();
    expect(sanitizeReplaySave({ ...save, speed: -5, trades: [{ id: 1 }], orders: ['x'] })).toMatchObject({ speed: 400, trades: [], orders: [] });
  });
  it('is saved on exit and resumed on the same market and time', () => {
    useWorkspace.getState().setSymbol('EURUSD');
    useWorkspace.getState().setTimeframe('15m');
    // Markets are stored under their broker's key, e.g. DERIV:EURUSD.
    const market = useWorkspace.getState().chart.symbol;
    useReplay.setState({ status: 'on', now: save.now, speed: 200, playing: true });
    expect(useReplay.getState().saveAndExit()).toBe(true);
    expect(useReplay.getState().status).toBe('off');
    expect(useWorkspace.getState().replaySave).toMatchObject({ symbol: market, timeframe: '15m', now: save.now, speed: 200 });

    useWorkspace.getState().setSymbol('GBPUSD');
    expect(useReplay.getState().resume()).toBe(true);
    expect(useReplay.getState()).toMatchObject({ status: 'on', now: save.now, speed: 200, playing: false });
    expect(useWorkspace.getState().chart.symbol).toBe(market);
    useReplay.getState().exit();
  });
  it('has nothing to resume or save when none exists', () => {
    useWorkspace.getState().setReplaySave(null);
    expect(useReplay.getState().resume()).toBe(false);
    expect(useReplay.getState().saveAndExit()).toBe(false);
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
