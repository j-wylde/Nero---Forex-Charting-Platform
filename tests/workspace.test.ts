import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { extend, distanceToSegment, indexToTime, timeToIndex } from '@/lib/drawings/geometry';
import { createDrawing, isDrawing, moveHandle, POSITION_WIDTH_HANDLE, positionOutcome, riskReward, toolDefaults } from '@/lib/drawings/model';
import { DEFAULT_LIMITS, limitsFromRows } from '@/lib/entitlements';
import { toCsv } from '@/lib/export';
import { startSync, type RemoteState, type Repository, type SyncStatus } from '@/lib/persistence/sync';
import { safeNextPath } from '@/lib/supabase/config';
import { parseWatchlist } from '@/lib/watchlistFile';
import { activeSymbols, defaultPersisted, paneDocument, sanitizePersisted, useWorkspace } from '@/store/workspace';

const state = () => useWorkspace.getState();
const reset = () => useWorkspace.setState({ ...defaultPersisted(), limits: DEFAULT_LIMITS, past: [], future: [], selectedDrawing: null, clipboard: null, tool: null });
const line = () => createDrawing('trend', [{ time: 100, price: 1 }, { time: 200, price: 2 }]);

beforeEach(reset);

describe('drawing geometry', () => {
  const times = [100, 160, 220, 400].map((time) => ({ time }));
  it('maps time to bar index and back, including the future', () => {
    for (const time of [40, 100, 130, 220, 310, 400, 520]) expect(indexToTime(times, timeToIndex(times, time, 60), 60)).toBe(time);
    expect(timeToIndex(times, 520, 60)).toBe(5);
  });
  it('keeps an anchor between bars when the timeframe changes', () => {
    expect(timeToIndex(times, 190, 60)).toBe(1.5);
  });
  it('measures distance and extends rays', () => {
    expect(distanceToSegment({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(3);
    const [from, to] = extend({ x: 0, y: 0 }, { x: 1, y: 1 }, 100, 100, false);
    expect(from).toEqual({ x: 0, y: 0 });
    expect(to.x).toBeGreaterThan(100);
  });
});

describe('position tools', () => {
  const position = (type: 'long' | 'short') => createDrawing(type, [{ time: 100, price: 100 }, { time: 900, price: 95 }]);
  it('starts at 2R on the correct side', () => {
    expect(position('long').points.map((p) => p.price)).toEqual([100, 95, 110]);
    expect(riskReward(position('long')).ratio).toBe(2);
    expect(position('short').points.map((p) => p.price)).toEqual([100, 105, 90]);
  });
  it('moves only the stop when the stop is dragged', () => {
    const long = position('long');
    const moved = moveHandle(long, 1, { time: 5000, price: 90 });
    expect(moved.points.map((p) => p.price)).toEqual([100, 90, 110]);
    expect(moved.points.map((p) => p.time)).toEqual(long.points.map((p) => p.time));
  });
  it('moves only the target when the target is dragged, and only the width from the side handle', () => {
    const long = position('long');
    expect(moveHandle(long, 2, { time: 5000, price: 130 }).points.map((p) => p.price)).toEqual([100, 95, 130]);
    const wider = moveHandle(long, POSITION_WIDTH_HANDLE, { time: 2000, price: 55 });
    expect(wider.points.map((p) => p.price)).toEqual([100, 95, 110]);
    expect(wider.points.map((p) => p.time)).toEqual([100, 2000, 2000]);
  });
  it('keeps stop and target on their own side of the entry', () => {
    const long = position('long');
    expect(moveHandle(long, 1, { time: 900, price: 105 }).points[1].price).toBe(95);
    expect(moveHandle(long, 2, { time: 900, price: 99 }).points[2].price).toBe(110);
  });
  it('reports how the trade played out on the bars it covers', () => {
    const bar = (time: number, low: number, high: number) => ({ time, open: 100, high, low, close: 100, volume: 1 });
    const long = position('long');
    expect(positionOutcome(long, [bar(200, 99, 101), bar(300, 99, 111)])).toMatchObject({ state: 'target' });
    expect(positionOutcome(long, [bar(200, 94, 111)])).toMatchObject({ state: 'stop' });
    expect(positionOutcome(long, [bar(2000, 80, 130)])).toMatchObject({ state: 'pending', move: 0 });
  });
  it('validates stored objects', () => {
    expect(isDrawing(line())).toBe(true);
    expect(isDrawing({ ...line(), points: [] })).toBe(false);
    expect(isDrawing({ ...line(), type: 'evil' })).toBe(false);
  });
});

describe('workspace store', () => {
  it('keeps drawings per market and supports undo and redo', () => {
    state().commitDrawings([line()]);
    state().setSymbol('BINANCE:ETHUSD');
    expect(state().drawings['BINANCE:ETHUSD']).toBeUndefined();
    expect(state().drawings['BINANCE:BTCUSD']).toHaveLength(1);
    state().undo();
    expect(state().drawings['BINANCE:BTCUSD'] ?? []).toHaveLength(0);
    state().redo();
    expect(state().drawings['BINANCE:BTCUSD']).toHaveLength(1);
  });
  it('copies, pastes and deletes', () => {
    const original = line();
    state().commitDrawings([original]);
    state().select(original.id);
    state().copySelected();
    state().paste();
    const [, copy] = state().drawings['BINANCE:BTCUSD'];
    expect(copy.id).not.toBe(original.id);
    state().removeDrawing(copy.id);
    expect(state().drawings['BINANCE:BTCUSD']).toEqual([original]);
    expect(state().selectedDrawing).toBeNull();
  });
  it('enforces plan limits from configuration', () => {
    useWorkspace.setState({ limits: limitsFromRows([{ key: 'indicators_per_chart', value: 1 }, { key: 'saved_layouts', value: null }]) });
    state().addIndicator('rsi');
    state().addIndicator('rsi');
    expect(state().chart.indicators).toHaveLength(1);
    expect(state().notice).toContain('1 indicators');
    expect(state().limits.saved_layouts).toBeNull();
  });
  it('saves, changes, restores, renames and duplicates layouts', () => {
    state().setTimeframe('4h');
    state().addIndicator('tdi');
    state().saveLayout('ICT');
    const id = state().activeLayoutId!;
    state().setTimeframe('5m');
    state().loadLayout(id);
    expect(state().chart).toMatchObject({ timeframe: '4h' });
    expect(state().chart.indicators[0].type).toBe('tdi');
    state().renameLayout(id, 'London');
    state().duplicateLayout(id);
    expect(state().layouts.map((l) => l.name)).toEqual(['London copy', 'London']);
    state().deleteLayout(id);
    expect(state().activeLayoutId).toBeNull();
  });
  it('gives each drawing tool its own style', () => {
    const trend = line();
    state().commitDrawings([trend]);
    state().updateDrawing(trend.id, { style: { ...trend.style, color: '#ff0000', width: 3 } });
    expect(toolDefaults('trend', state().toolStyles).style).toMatchObject({ color: '#ff0000', width: 3 });
    for (const other of ['rect', 'hline', 'ray', 'text', 'long'] as const) {
      expect(toolDefaults(other, state().toolStyles).style.color, other).not.toBe('#ff0000');
    }
    const rect = createDrawing('rect', [{ time: 1, price: 1 }, { time: 2, price: 2 }], toolDefaults('rect', state().toolStyles));
    expect(rect.style.color).not.toBe('#ff0000');
  });
  it('remembers the rectangle middle line setting for rectangles only', () => {
    const rect = createDrawing('rect', [{ time: 1, price: 1 }, { time: 2, price: 2 }]);
    expect(rect.options?.middleLine).toBeFalsy();
    state().commitDrawings([rect]);
    state().updateDrawing(rect.id, { options: { ...rect.options!, middleLine: true } });
    expect(toolDefaults('rect', state().toolStyles).options.middleLine).toBe(true);
    expect(toolDefaults('channel', state().toolStyles).options.middleLine).not.toBe(true);
  });
  it('manages several watchlists', () => {
    expect(state().createWatchlist('Gold')).toBe(true);
    expect(state().createWatchlist('Gold')).toBe(false);
    state().replaceWatchlist(['DERIV:EURUSD', 'DERIV:XAUUSD', 'FAKE', 'DERIV:EURUSD', 'BINANCE:BTCUSD']);
    state().moveInWatchlist('BINANCE:BTCUSD', 0);
    expect(activeSymbols(state())).toEqual(['BINANCE:BTCUSD', 'DERIV:EURUSD', 'DERIV:XAUUSD']);
    state().addToWatchlist('BINANCE:SOLUSD', 'Main');
    expect(state().watchlists.map((w) => w.name)).toEqual(['Main', 'Gold']);
    expect(state().renameWatchlist('Gold', 'Metals')).toBe(true);
    expect(state().activeWatchlist).toBe('Metals');
    state().deleteWatchlist('Metals');
    state().deleteWatchlist('Main');
    expect(state().watchlists.map((w) => w.name)).toEqual(['Main']);
    expect(activeSymbols(state())).toContain('BINANCE:SOLUSD');
  });
  it('keeps each chart of a grid separate unless linked', () => {
    state().setGrid('4');
    expect(state().multi.panes).toHaveLength(4);
    expect(new Set(state().multi.panes.map((_, i) => paneDocument(state(), i).symbol)).size).toBe(4);
    state().setActivePane(1);
    state().setSymbol('DERIV:XAUUSD');
    state().setTimeframe('15m');
    state().addIndicator('rsi');
    expect(paneDocument(state(), 0)).toMatchObject({ symbol: 'BINANCE:BTCUSD', timeframe: '1h', indicators: [] });
    state().setActivePane(0);
    expect(paneDocument(state(), 1)).toMatchObject({ symbol: 'DERIV:XAUUSD', timeframe: '15m' });
    expect(paneDocument(state(), 1).indicators).toHaveLength(1);
    state().setSync({ timeframe: true });
    state().setTimeframe('4h');
    expect([0, 1, 2, 3].map((i) => paneDocument(state(), i).timeframe)).toEqual(['4h', '4h', '4h', '4h']);
    state().setSync({ symbol: true });
    expect([0, 1, 2, 3].map((i) => paneDocument(state(), i).symbol)).toEqual(Array(4).fill('BINANCE:BTCUSD'));
  });
  it('saves and restores a grid in a layout, and survives a reload', () => {
    state().setGrid('2h');
    state().setActivePane(1);
    state().setSymbol('DERIV:XAUUSD');
    state().saveLayout('Two');
    const id = state().activeLayoutId!;
    state().setGrid('1');
    expect(state().chart.symbol).toBe('DERIV:XAUUSD');
    state().setSymbol('DERIV:GBPUSD');
    state().loadLayout(id);
    expect(state().multi.grid).toBe('2h');
    expect(state().chart.symbol).toBe('DERIV:XAUUSD');
    const restored = sanitizePersisted(JSON.parse(JSON.stringify(state())));
    expect(restored.multi.panes.map((p) => p.symbol)).toEqual(state().multi.panes.map((p) => p.symbol));
    expect(restored.layouts[0].document.multi?.grid).toBe('2h');
  });
  it('keeps saved script versions and removes deleted scripts from every chart', () => {
    const id = state().saveScript(null, 'Mine', 'plot(close)')!;
    state().applyScript(id);
    state().saveScript(id, 'Mine', 'plot(open)');
    expect(state().scripts[0].versions.map((v) => v.source)).toEqual(['plot(close)']);
    expect(state().chart.scripts).toHaveLength(1);
    state().setGrid('2h');
    state().setActivePane(1);
    state().applyScript(id);
    state().deleteScript(id);
    expect([0, 1].flatMap((i) => paneDocument(state(), i).scripts)).toEqual([]);
  });
  it('repairs corrupt saved data instead of crashing', () => {
    const fixed = sanitizePersisted({
      chart: { symbol: 'NOPE', timeframe: 'zz', chartType: 'x', indicators: [{ uid: 'a', type: 'gone' }] } as never,
      drawings: { BTCUSD: [line(), { bad: true } as never], NOPE: [] },
      watchlists: 'x' as never,
      multi: { grid: '99', panes: 'x', active: 12 } as never,
      alerts: [{ id: 1 } as never],
    });
    expect(fixed.chart).toMatchObject({ symbol: 'BINANCE:BTCUSD', timeframe: '1h', chartType: 'candles', indicators: [] });
    expect(fixed.drawings['BINANCE:BTCUSD']).toHaveLength(1);
    expect(fixed.drawings.NOPE).toBeUndefined();
    expect(fixed.watchlists[0].symbols.length).toBeGreaterThan(0);
    expect(fixed.multi).toMatchObject({ grid: '1', active: 0 });
    expect(fixed.alerts).toEqual([]);
  });
  it('removes drawings, indicators or both, keeping locked drawings unless asked', () => {
    const locked = { ...line(), locked: true };
    state().commitDrawings([line(), locked]);
    state().addIndicator('rsi');
    state().applyScript(state().saveScript(null, 'Mine', 'plot(close)')!);
    state().removeObjects('drawings');
    expect(state().drawings['BINANCE:BTCUSD']).toEqual([locked]);
    expect(state().chart.indicators).toHaveLength(1);
    state().undo();
    expect(state().drawings['BINANCE:BTCUSD']).toHaveLength(2);
    useWorkspace.setState({ removeLocked: true });
    state().removeObjects('both');
    expect(state().drawings['BINANCE:BTCUSD'] ?? []).toEqual([]);
    expect([state().chart.indicators, state().chart.scripts]).toEqual([[], []]);
    state().undo();
    expect(state().chart.scripts).toHaveLength(1);
    expect(state().drawings['BINANCE:BTCUSD']).toHaveLength(2);
  });
  it('keeps the chart theme apart from the interface theme', () => {
    state().setSettings({ canvas: { background: '#101010' }, candles: { body: true, border: false, wick: true, bodyUp: '#ffffff' } });
    state().setTheme('light');
    expect(state()).toMatchObject({ theme: 'light', chartTheme: 'dark' });
    state().setChartTheme('light');
    // A theme change replaces custom surface colours but keeps candle colours.
    expect(state().chart.settings.canvas).toBeUndefined();
    expect(state().chart.settings.candles?.bodyUp).toBe('#ffffff');
    expect(sanitizePersisted({ theme: 'light' }).chartTheme).toBe('light');
    const dirty = sanitizePersisted({ chart: { ...state().chart, settings: { ...state().chart.settings, canvas: { background: 'url(x)' } } as never } });
    expect(dirty.chart.settings.canvas).toEqual({});
  });
  it('carries the first version’s single watchlist forward', () => {
    expect(sanitizePersisted({ watchlist: ['DERIV:XAUUSD', 'NOPE'] }).watchlists).toEqual([{ name: 'Main', symbols: ['DERIV:XAUUSD'] }]);
  });
});

function memoryRepo(initial: Partial<RemoteState> = {}) {
  const remote: RemoteState = { preferences: null, watchlists: null, documents: {}, drawings: {}, layouts: [], limits: DEFAULT_LIMITS, ...initial };
  const log: string[] = [];
  const repo: Repository = {
    load: async () => structuredClone(remote),
    savePreferences: async (p) => { log.push('preferences'); remote.preferences = p; },
    saveWatchlist: async (w) => {
      log.push(`watchlist:${w.name}`);
      remote.watchlists = [...(remote.watchlists ?? []).filter((x) => x.name !== w.name), w];
    },
    deleteWatchlist: async (name) => { log.push(`unlist:${name}`); remote.watchlists = (remote.watchlists ?? []).filter((x) => x.name !== name); },
    saveDocument: async (kind, data) => { log.push(`document:${kind}`); remote.documents![kind] = data; },
    saveDrawings: async (s, d) => { log.push(`drawings:${s}`); if (d.length) remote.drawings[s] = d; else delete remote.drawings[s]; },
    saveLayout: async (l) => { log.push('layout'); remote.layouts = [l, ...remote.layouts.filter((x) => x.id !== l.id)]; },
    deleteLayout: async (id) => { log.push('delete'); remote.layouts = remote.layouts.filter((l) => l.id !== id); },
  };
  return { remote, repo, log };
}

describe('account sync', () => {
  afterEach(() => vi.useRealTimers());
  const statuses: SyncStatus[] = [];
  const note = (s: SyncStatus) => statuses.push(s);

  it('seeds an empty account with guest work, then writes only changes', async () => {
    state().commitDrawings([line()]);
    state().saveLayout('Guest');
    const { remote, repo, log } = memoryRepo();
    const session = (await startSync(useWorkspace, repo, 'user-a', note, 0))!;
    expect(remote.drawings['BINANCE:BTCUSD']).toHaveLength(1);
    expect(remote.layouts[0].name).toBe('Guest');
    expect(state().ownerId).toBe('user-a');
    log.length = 0;
    state().addToWatchlist('BINANCE:SOLUSD');
    await session.flush();
    expect(log).toEqual(['watchlist:Main']);
    log.length = 0;
    state().saveScript(null, 'Mine', 'plot(close)');
    state().createWatchlist('Gold');
    await session.flush();
    expect(log.sort()).toEqual(['document:scripts', 'preferences', 'watchlist:Gold']);
    log.length = 0;
    state().deleteWatchlist('Gold');
    await session.flush();
    expect(log).toContain('unlist:Gold');
    state().deleteLayout(remote.layouts[0].id);
    state().commitDrawings([]);
    await session.stop();
    expect(remote.layouts).toEqual([]);
    expect(remote.drawings).toEqual({});
  });

  it('restores account data on sign-in, replacing local guest data', async () => {
    state().commitDrawings([line()]);
    const saved = line();
    const { repo, log } = memoryRepo({ watchlists: [{ name: 'Main', symbols: ['DERIV:XAUUSD'] }], drawings: { 'DERIV:XAUUSD': [saved] } });
    await startSync(useWorkspace, repo, 'user-a', note, 0);
    expect(activeSymbols(state())).toEqual(['DERIV:XAUUSD']);
    expect(state().drawings).toEqual({ 'DERIV:XAUUSD': [saved] });
    expect(log).toEqual([]);
  });

  it('moves drawings saved under an earlier symbol name, writing before deleting', async () => {
    const saved = line();
    const { remote, repo, log } = memoryRepo({ watchlists: [{ name: 'Main', symbols: ['XAUUSD'] }], drawings: { XAUUSD: [saved] } });
    const session = (await startSync(useWorkspace, repo, 'user-a', note, 0))!;
    expect(state().drawings).toEqual({ 'DERIV:XAUUSD': [saved] });
    expect(log.filter((l) => l.startsWith('drawings'))).toEqual(['drawings:DERIV:XAUUSD', 'drawings:XAUUSD']);
    expect(remote.drawings).toEqual({ 'DERIV:XAUUSD': [saved] });
    // Deleting afterwards is final: nothing comes back at the next sign-in.
    state().setSymbol('DERIV:XAUUSD');
    state().commitDrawings([]);
    await session.stop();
    expect(remote.drawings).toEqual({});
  });

  it('never uploads another account’s data to a new account', async () => {
    state().commitDrawings([line()]);
    useWorkspace.setState({ ownerId: 'user-a' });
    const { remote, repo } = memoryRepo();
    await startSync(useWorkspace, repo, 'user-b', note, 0);
    expect(remote.drawings).toEqual({});
    expect(state().drawings).toEqual({});
  });

  it('keeps working before the document table exists', async () => {
    state().saveScript(null, 'Local', 'plot(close)');
    useWorkspace.setState({ ownerId: 'u' });
    const { repo, log } = memoryRepo({ documents: null, watchlists: [{ name: 'Main', symbols: ['DERIV:XAUUSD'] }] });
    const session = (await startSync(useWorkspace, repo, 'u', note, 0))!;
    expect(state().scripts.map((s) => s.name)).toEqual(['Local']);
    state().saveScript(null, 'Second', 'plot(open)');
    await session.flush();
    expect(log.filter((l) => l.startsWith('document'))).toEqual([]);
    await session.stop();
  });

  it('writes nothing when loading fails', async () => {
    const { repo, log } = memoryRepo();
    repo.load = async () => { throw new Error('offline'); };
    expect(await startSync(useWorkspace, repo, 'u', note, 0)).toBeNull();
    expect(log).toEqual([]);
    expect(statuses.at(-1)).toBe('error');
  });

  it('retries failed saves', async () => {
    vi.useFakeTimers();
    const { remote, repo } = memoryRepo();
    const session = (await startSync(useWorkspace, repo, 'u', note, 10))!;
    const original = repo.saveWatchlist;
    repo.saveWatchlist = async () => { throw new Error('offline'); };
    state().addToWatchlist('BINANCE:SOLUSD');
    await vi.advanceTimersByTimeAsync(20);
    expect(statuses.at(-1)).toBe('error');
    repo.saveWatchlist = original;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(remote.watchlists?.[0].symbols).toContain('BINANCE:SOLUSD');
    await session.stop();
  });
});

describe('files and redirects', () => {
  it('escapes CSV and neutralises spreadsheet formulas', () => {
    expect(toCsv(['a', 'b'], [['=1+1', -2], ['x,"y"', 3]])).toBe('a,b\r\n\'=1+1,-2\r\n"x,""y""",3');
  });
  it('imports common watchlist formats', () => {
    expect(parseWatchlist('OTHER:EURUSD, BINANCE:BTCUSD\nXAU/USD junk')).toEqual(['DERIV:EURUSD', 'BINANCE:BTCUSD', 'DERIV:XAUUSD']);
    expect(parseWatchlist('{"symbols":["us30",5]}')).toEqual(['DERIV:US30']);
  });
  it('allows only same-site redirects', () => {
    expect(safeNextPath('/auth/update-password')).toBe('/auth/update-password');
    for (const bad of ['//evil.com', '/\\evil.com', 'https://evil.com', '', null]) expect(safeNextPath(bad)).toBe('/');
  });
});

describe('object tree actions', () => {
  it('clones an indicator below the original, as one undo step', () => {
    state().addIndicator('rsi');
    state().addIndicator('ema');
    const [first] = state().chart.indicators.filter((i) => i.type === 'rsi');
    state().cloneIndicator(first.uid);
    const list = state().chart.indicators;
    const at = list.findIndex((i) => i.uid === first.uid);
    expect(list[at + 1].type).toBe('rsi');
    expect(list[at + 1].uid).not.toBe(first.uid);
    expect(list[at + 1].params).toEqual(first.params);
    expect(list[at + 1].params).not.toBe(first.params);
    state().undo();
    expect(state().chart.indicators.filter((i) => i.type === 'rsi')).toHaveLength(1);
  });
  it('keeps the object tree as a side panel tab', () => {
    const saved = defaultPersisted();
    expect(sanitizePersisted({ ...saved, panels: { ...saved.panels, rightTab: 'objects' } }).panels.rightTab).toBe('objects');
  });
});
