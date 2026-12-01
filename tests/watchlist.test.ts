import { beforeEach, describe, expect, it } from 'vitest';
import { lineValueAt } from '@/lib/alerts/engine';
import type { Alert } from '@/lib/alerts/model';
import { createDrawing } from '@/lib/drawings/model';
import { DEFAULT_LIMITS } from '@/lib/entitlements';
import { requireTimeframe } from '@/lib/market/timeframes';
import {
  collapseKey, groupEntries, insertIntoSection, moveEntry, moveSection, onlySymbols, sectionEntry,
} from '@/lib/watchlist';
import { parseWatchlist } from '@/lib/watchlistFile';
import { activeEntries, activeSymbols, defaultPersisted, sanitizePersisted, useWorkspace } from '@/store/workspace';

const state = () => useWorkspace.getState();
beforeEach(() => useWorkspace.setState({ ...defaultPersisted(), limits: DEFAULT_LIMITS, past: [], future: [] }));

const list = ['a', '###One', 'b', 'c', '###Two', 'd'];

describe('watchlist sections', () => {
  it('groups markets under their headings', () => {
    expect(groupEntries(list)).toEqual([
      { section: null, symbols: ['a'] }, { section: '###One', symbols: ['b', 'c'] }, { section: '###Two', symbols: ['d'] },
    ]);
    // Nothing above the first heading means no unnamed group.
    expect(groupEntries(['###One']).map((g) => g.section)).toEqual(['###One']);
    expect(groupEntries([])).toEqual([{ section: null, symbols: [] }]);
    expect(onlySymbols(list)).toEqual(['a', 'b', 'c', 'd']);
    expect(onlySymbols(list)).toBe(onlySymbols(list));
  });
  it('places and moves markets and whole sections', () => {
    expect(insertIntoSection(list, 'e', '###One')).toEqual(['a', '###One', 'b', 'c', 'e', '###Two', 'd']);
    expect(insertIntoSection(list, 'd', null)).toEqual(['a', 'd', '###One', 'b', 'c', '###Two']);
    expect(insertIntoSection(list, 'a', '###Two')).toEqual(['###One', 'b', 'c', '###Two', 'd', 'a']);
    expect(moveEntry(list, 'd', 0)).toEqual(['d', 'a', '###One', 'b', 'c', '###Two']);
    expect(moveSection(list, '###Two', '###One')).toEqual(['a', '###Two', 'd', '###One', 'b', 'c']);
    expect(moveSection(list, '###One', null)).toEqual(['a', '###Two', 'd', '###One', 'b', 'c']);
  });
  it('tidies typed names', () => {
    expect(sectionEntry('  ## Focus,\n pairs  ')).toBe('###Focus pairs');
    expect(sectionEntry(' ### ')).toBeNull();
    expect(sectionEntry('x'.repeat(90))).toHaveLength(43);
  });
  it('reads sections from text and JSON files', () => {
    expect(parseWatchlist('###Focus pairs, DERIV:EURUSD, BINANCE:BTCUSD\n###Crypto,ETHUSD junk')).toEqual(
      ['###Focus pairs', 'DERIV:EURUSD', 'BINANCE:BTCUSD', '###Crypto', 'BINANCE:ETHUSD']);
    expect(parseWatchlist('{"symbols":["###Majors","DERIV:EURUSD"]}')).toEqual(['###Majors', 'DERIV:EURUSD']);
  });

  it('adds, renames, folds and removes sections without losing markets', () => {
    const markets = activeSymbols(state());
    expect(state().addSection('Focus', activeEntries(state())[0])).toBe(true);
    expect(activeEntries(state())[0]).toBe('###Focus');
    expect(state().addSection('Focus')).toBe(false);
    state().toggleSection('###Focus');
    expect(state().renameSection('###Focus', 'Watch today')).toBe(true);
    expect(state().collapsedSections).toEqual([collapseKey('Main', '###Watch today')]);
    expect(state().renameWatchlist('Main', 'Trading')).toBe(true);
    expect(state().collapsedSections).toEqual([collapseKey('Trading', '###Watch today')]);
    state().removeSection('###Watch today');
    expect(state().collapsedSections).toEqual([]);
    expect(activeSymbols(state())).toEqual(markets);
  });

  it('adds a market to a chosen section', () => {
    state().addToWatchlist('BINANCE:SOLUSD', undefined, '###Forex');
    const forex = groupEntries(activeEntries(state())).find((g) => g.section === '###Forex')!;
    expect(forex.symbols.at(-1)).toBe('BINANCE:SOLUSD');
  });

  it('does not count headings towards the symbol limit', () => {
    const markets = activeSymbols(state()).length;
    useWorkspace.setState({ limits: { ...DEFAULT_LIMITS, watchlist_symbols: markets + 1 } });
    state().addToWatchlist('BINANCE:SOLUSD');
    state().addToWatchlist('BINANCE:XRPUSD');
    expect(activeSymbols(state())).toHaveLength(markets + 1);
    state().replaceWatchlist(['###A', 'DERIV:EURUSD', '###B', 'DERIV:GBPUSD']);
    useWorkspace.setState({ limits: { ...DEFAULT_LIMITS, watchlist_symbols: 1 } });
    state().replaceWatchlist(['###A', 'DERIV:EURUSD', '###B', 'DERIV:GBPUSD']);
    expect(activeEntries(state())).toEqual(['###A', 'DERIV:EURUSD', '###B']);
  });

  it('keeps sections and folded state through storage, dropping bad ones', () => {
    const saved = sanitizePersisted({
      watchlists: [{ name: 'Main', symbols: ['###  Mine ', 'DERIV:XAUUSD', '###', 'NOPE', '###Mine'] }],
      collapsedSections: [collapseKey('Main', '###Mine'), collapseKey('Main', '###Gone'), 7 as never],
    });
    expect(saved.watchlists[0].symbols).toEqual(['###Mine', 'DERIV:XAUUSD']);
    expect(saved.collapsedSections).toEqual([collapseKey('Main', '###Mine')]);
  });
});

describe('favourite tools', () => {
  it('stars and unstars tools and pointers, keeping only known ones', () => {
    state().toggleFavoriteTool('hray');
    state().toggleFavoriteTool('cursor:arrow');
    expect(state()).toMatchObject({ favoriteTools: ['hray', 'cursor:arrow'], favoriteBar: true });
    state().toggleFavoriteTool('hray');
    expect(state().favoriteTools).toEqual(['cursor:arrow']);
    expect(sanitizePersisted({ favoriteTools: ['cursor:cross', 'nope', 'trend'] as never }).favoriteTools).toEqual(['cursor:cross', 'trend']);
  });
});

describe('new line tools and alert dragging', () => {
  const hour = requireTimeframe('1h');
  const T = 1_700_000_000 - (1_700_000_000 % 3600);
  const bars = Array.from({ length: 5 }, (_, i) => ({ time: T + i * 3600, open: 1, high: 1, low: 1, close: 1, volume: 0 }));
  const points = [{ time: T + 3600, price: 10 }, { time: T + 10800, price: 14 }];

  it('watches horizontal rays and cross lines at their price', () => {
    const ray = createDrawing('hray', [points[0]]);
    expect(lineValueAt(ray, bars, hour, 0)).toBeNaN();
    expect(lineValueAt(ray, bars, hour, 4)).toBe(10);
    expect(lineValueAt(createDrawing('cross', [points[0]]), bars, hour, 0)).toBe(10);
  });
  it('ends info and angle lines at their points', () => {
    for (const type of ['info', 'angle'] as const) {
      const line = createDrawing(type, points);
      expect(lineValueAt(line, bars, hour, 2)).toBe(12);
      expect(lineValueAt(line, bars, hour, 4)).toBeNaN();
    }
  });
  it('moves a price alert and forgets what it fired on before', () => {
    const alert: Alert = {
      id: 'a1', symbol: 'DERIV:EURUSD', timeframe: '1h', condition: { kind: 'price', op: 'cross', value: 1.1 },
      frequency: 'once_per_bar', status: 'active', message: '', notify: { browser: false, sound: false, webhook: '' },
      createdAt: 1, expiresAt: null, lastFiredAt: 5, lastFiredBar: 5,
    } as unknown as Alert;
    useWorkspace.setState({ alerts: [alert] });
    state().moveAlert('a1', 1.2);
    expect(state().alerts[0]).toMatchObject({ condition: { value: 1.2 }, lastFiredAt: null, lastFiredBar: null });
    expect(state().alerts[0].createdAt).toBeGreaterThan(1);
  });
});
