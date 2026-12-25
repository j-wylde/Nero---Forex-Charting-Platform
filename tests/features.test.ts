import { describe, expect, it, vi } from 'vitest';
import { alertMessage, describeAlert, validWebhook } from '@/lib/alerts/describe';
import { afterFiring, evaluateAlert, lineValueAt } from '@/lib/alerts/engine';
import { DEFAULT_NOTIFY, isAlert, type Alert, type Condition } from '@/lib/alerts/model';
import { AlertMonitor, type MonitorDeps } from '@/lib/alerts/monitor';
import { createDrawing } from '@/lib/drawings/model';
import { alignInRect, alignOnSegment, wrapText } from '@/lib/drawings/text';
import { journalStats, journalToCsv, type JournalEntry } from '@/lib/journal';
import { requireTimeframe } from '@/lib/market/timeframes';
import { MarketError, type Candle, type CandleResponse } from '@/lib/market/types';
import { closedCount, ReplaySession } from '@/lib/replay/session';
import { scanMarkets } from '@/lib/screener/scan';
import { passes, ratingLabel, screenValues } from '@/lib/screener/screen';
import { tradeMarkers } from '@/lib/script/chartRunner';
import { barsThrough } from '@/lib/script/output';
import { checkExit, validBracket } from '@/lib/trading/paper';
import { brokerSettings, EMPTY_FORM } from '@/store/tester';
import fixture from './fixtures/candles.json';

const hour = requireTimeframe('1h');
const T = 1_700_000_000 - (1_700_000_000 % 3600);
const bar = (i: number, close: number, high = close, low = close): Candle => ({ time: T + i * 3600, open: close, high, low, close, volume: 1 });

const alert = (condition: Condition, patch: Partial<Alert> = {}): Alert => ({
  id: 'a', symbol: 'EURUSD', timeframe: '1h', condition, frequency: 'once', message: '', notify: { ...DEFAULT_NOTIFY },
  status: 'active', createdAt: (T - 3600) * 1000, expiresAt: null, lastFiredAt: null, lastFiredBar: null, ...patch,
});
const input = (candles: Candle[], now = (candles.at(-1)!.time + 60) * 1000) => ({ candles, tf: hour, now, forexDay: true });

describe('alert engine', () => {
  const cross = alert({ kind: 'price', op: 'cross_up', value: 10 });

  it('needs to see the price move across the level', () => {
    const first = evaluateAlert(cross, input([bar(0, 11)]));
    expect(first.fired).toBeNull();
    const below = evaluateAlert(cross, input([bar(0, 9)]), first.seen);
    expect(below.fired).toBeNull();
    expect(evaluateAlert(cross, input([bar(0, 10.5, 10.5, 9)]), below.seen).fired).toEqual({ bar: T, price: 10.5 });
  });

  it('counts a spike inside the bar even when price came back', () => {
    const seen = evaluateAlert(cross, input([bar(0, 9)])).seen;
    expect(evaluateAlert(cross, input([bar(0, 9.5, 10.4, 9)]), seen).fired).not.toBeNull();
  });

  it('waits for the close when asked', () => {
    const onClose = { ...cross, frequency: 'once_per_close' as const };
    const candles = [bar(0, 9), bar(1, 11)];
    expect(evaluateAlert(onClose, input(candles)).fired).toBeNull();
    expect(evaluateAlert(onClose, input(candles, (T + 7200) * 1000)).fired).toEqual({ bar: T + 3600, price: 11 });
  });

  it('does not repeat within a bar or after expiry', () => {
    const each = alert({ kind: 'price', op: 'above', value: 10 }, { frequency: 'once_per_bar' });
    const fired = evaluateAlert(each, input([bar(0, 11)]));
    const after = { ...each, ...afterFiring(each, fired.fired!.bar, 1) };
    expect(after.status).toBe('active');
    expect(evaluateAlert(after, input([bar(0, 12)])).fired).toBeNull();
    expect(evaluateAlert(after, input([bar(0, 12), bar(1, 12)])).fired).not.toBeNull();
    expect(evaluateAlert({ ...each, expiresAt: 1 }, input([bar(0, 12)])).fired).toBeNull();
    expect(afterFiring(cross, T, 1).status).toBe('triggered');
  });

  it('watches percentage moves, indicators, script results and drawn lines', () => {
    const candles = [bar(0, 100), bar(1, 98)];
    expect(evaluateAlert(alert({ kind: 'percent', direction: 'down', percent: 1.5, bars: 1 }), input(candles)).fired).not.toBeNull();
    expect(evaluateAlert(alert({ kind: 'percent', direction: 'up', percent: 1.5, bars: 1 }), input(candles)).fired).toBeNull();
    const rsi = alert({ kind: 'indicator', indicator: 'rsi', params: {}, plot: 'rsi', op: 'above', value: 90 });
    expect(evaluateAlert(rsi, input(Array.from({ length: 40 }, (_, i) => bar(i, 10 + i)))).fired).not.toBeNull();
    const scripted = alert({ kind: 'script', scriptId: 's', title: 'x' });
    expect(evaluateAlert(scripted, { ...input(candles), triggered: [false, true] }).fired).not.toBeNull();
    expect(evaluateAlert(scripted, { ...input(candles), triggered: [true, false] }).fired).toBeNull();
    const trend = createDrawing('trend', [{ time: T, price: 10 }, { time: T + 7200, price: 12 }]);
    expect(lineValueAt(trend, [bar(0, 1), bar(1, 1), bar(2, 1)], hour, 1)).toBe(11);
    expect(lineValueAt(trend, [bar(0, 1), bar(1, 1), bar(2, 1), bar(3, 1)], hour, 3)).toBeNaN();
  });

  it('describes alerts, fills placeholders and accepts only https webhooks', () => {
    const a = alert({ kind: 'price', op: 'cross', value: 1.1 });
    expect(describeAlert(a)).toBe('EURUSD 1H: price crossing 1.10000');
    expect(alertMessage({ ...a, message: '{{ticker}} at {{close}} {{other}}' }, 'x', 1.2, 0)).toBe('EURUSD at 1.20000 {{other}}');
    expect(validWebhook('https://example.com/hook')).toBe(true);
    for (const bad of ['http://example.com', 'javascript:alert(1)', 'nope']) expect(validWebhook(bad)).toBe(false);
    expect(isAlert(a)).toBe(true);
    expect(isAlert({ ...a, condition: { kind: 'price', op: 'bad', value: 1 } })).toBe(false);
  });
});

describe('alert monitor', () => {
  function harness(alerts: Alert[]) {
    let candles = [bar(0, 9)];
    const log: string[] = [];
    let onScreen = false;
    const deps: MonitorDeps = {
      alerts: () => alerts,
      onScreen: () => (onScreen ? candles : null),
      watch: (symbol) => {
        log.push(`watch ${symbol}`);
        return { candles: () => candles, dispose: () => log.push(`stop ${symbol}`) };
      },
      drawing: () => undefined,
      script: async () => 'its script has been deleted',
      fire: (a, at) => {
        log.push(`fire ${a.id}`);
        Object.assign(a, afterFiring(a, at, 1));
      },
      expire: (a) => { log.push(`expire ${a.id}`); a.status = 'expired'; },
      suspend: (a, reason) => { log.push(`suspend ${a.id} ${reason}`); a.status = 'paused'; },
      now: () => (T + 60) * 1000,
    };
    return {
      monitor: new AlertMonitor(deps), log,
      move: (next: Candle[]) => { candles = next; },
      show: (value: boolean) => { onScreen = value; },
    };
  }

  it('shares one download per market, reuses charts on screen and fires once', async () => {
    const a = alert({ kind: 'price', op: 'cross', value: 10 });
    const b = alert({ kind: 'price', op: 'cross', value: 50 }, { id: 'b' });
    const h = harness([a, b]);
    await h.monitor.tick();
    expect(h.log).toEqual(['watch EURUSD']);
    h.show(true);
    h.move([bar(0, 11, 11, 9)]);
    await h.monitor.tick();
    await h.monitor.tick();
    expect(h.log).toEqual(['watch EURUSD', 'stop EURUSD', 'fire a']);
    h.monitor.dispose();
  });

  it('expires old alerts and pauses ones that can no longer be checked', async () => {
    const h = harness([
      alert({ kind: 'price', op: 'cross', value: 10 }, { id: 'old', expiresAt: 1 }),
      alert({ kind: 'drawing', drawingId: 'gone', op: 'cross' }, { id: 'line' }),
      alert({ kind: 'script', scriptId: 'gone', title: 't' }, { id: 'code' }),
    ]);
    await h.monitor.tick();
    expect(h.log).toEqual(['expire old', 'watch EURUSD', 'suspend line the line it was watching has been deleted', 'suspend code its script has been deleted']);
    await h.monitor.tick();
    expect(h.log.at(-1)).toBe('stop EURUSD');
  });
});

describe('bar replay', () => {
  const all = Array.from({ length: 1200 }, (_, i) => bar(i, 100 + i));
  const source = vi.fn(async ({ limit, before }: { limit: number; before?: number }): Promise<CandleResponse> => {
    const eligible = before ? all.filter((c) => c.time < before) : all;
    const candles = eligible.slice(-limit);
    return {
      candles, source: 'binance', sourceSymbol: 'BTCUSDT', hasMore: eligible.length > candles.length, aggregatedFrom: null,
      forming: [], nativeInterval: '1h', live: { kind: 'poll', seconds: 60 }, rejected: 0,
    };
  });

  it('never hands over a bar that had not closed at the replay time', async () => {
    const shown: Candle[][] = [];
    const clock = () => all.at(-1)!.time + 7200;
    const session = new ReplaySession('BTCUSD', '1h', {
      onReset: (c) => shown.push([...c]),
      onMerge: (c) => shown.push([...c]),
      onUpdate: (_c, list) => shown.push([...list]),
      onInfo: () => undefined,
    }, source, clock);
    let now = all[700].time + 1800; // halfway through bar 700
    await session.load(now);
    expect(shown.at(-1)!.at(-1)!.time).toBe(all[699].time);
    for (let step = 0; step < 150; step += 1) {
      now = (await session.nextTime())!;
      session.seek(now);
      const last = shown.at(-1)!.at(-1)!;
      expect(last.time + 3600).toBeLessThanOrEqual(now);
    }
    expect(session.last!.time).toBe(all[849].time);
    session.seek(session.previousTime()!);
    expect(session.last!.time).toBe(all[848].time);
    expect(closedCount(all, hour, now)).toBeGreaterThan(0);
  });

  it('starts at the earliest bars when the broker has nothing at or before the chosen start', async () => {
    // History exists only from bar 300 on; the user asks for bar 10.
    const late = all.slice(300);
    const lateSource = vi.fn(async ({ limit, before }: { limit: number; before?: number }): Promise<CandleResponse> => {
      const eligible = before ? late.filter((c) => c.time < before) : late;
      const candles = eligible.slice(-limit);
      return {
        candles, source: 'capital', sourceSymbol: 'GOLD', hasMore: eligible.length > candles.length, aggregatedFrom: null,
        forming: [], nativeInterval: '1h', live: { kind: 'poll', seconds: 60 }, rejected: 0,
      };
    });
    let view: Candle[] = [];
    let shifted: [number, number] | null = null;
    const infos: string[] = [];
    const session = new ReplaySession('XAUUSD', '1h', {
      onReset: (c) => { view = [...c]; },
      onMerge: (c) => { view = [...c]; },
      onShift: (now, first) => { shifted = [now, first]; },
      onUpdate: (_c, list) => { view = [...list]; },
      onInfo: (i) => infos.push(i.status),
    }, lateSource, () => all.at(-1)!.time + 7200);
    await session.load(all[10].time + 1800);
    expect(shifted).not.toBeNull();
    expect(shifted![1]).toBe(late[0].time);
    // Replay time moved to the close of the 100th bar; nothing after it is shown.
    expect(view[0].time).toBe(late[0].time);
    expect(view.at(-1)!.time).toBe(late[99].time);
    expect(view.at(-1)!.time + 3600).toBeLessThanOrEqual(shifted![0]);
    expect(infos.at(-1)).toBe('historical');
    expect((await session.nextTime())).toBe(late[100].time + 3600);
  });

  it('asks the broker where its history starts instead of searching forward', async () => {
    const late = all.slice(300);
    const lateSource = vi.fn(async ({ limit, before }: { limit: number; before?: number }): Promise<CandleResponse> => {
      const eligible = before ? late.filter((c) => c.time < before) : late;
      const candles = eligible.slice(-limit);
      return {
        candles, source: 'capital', sourceSymbol: 'GOLD', hasMore: eligible.length > candles.length, aggregatedFrom: null,
        forming: [], nativeInterval: '1h', live: { kind: 'poll', seconds: 60 }, rejected: 0,
      };
    });
    const earliest = vi.fn(async () => late[0].time);
    let view: Candle[] = [];
    let shifted: [number, number] | null = null;
    const session = new ReplaySession('XAUUSD', '1h', {
      onReset: (c) => { view = [...c]; },
      onMerge: (c) => { view = [...c]; },
      onShift: (now, first) => { shifted = [now, first]; },
      onUpdate: (_c, list) => { view = [...list]; },
      onInfo: () => undefined,
    }, lateSource, () => all.at(-1)!.time + 7200, earliest);
    await session.load(all[10].time + 1800);
    expect(earliest).toHaveBeenCalledTimes(1);
    expect(shifted![1]).toBe(late[0].time);
    expect(view[0].time).toBe(late[0].time);
    expect(view.at(-1)!.time).toBe(late[99].time);
    // One empty first page, one page at the new start, then the hidden bars: no long search.
    expect(lateSource.mock.calls.length).toBeLessThan(8);
  });

  it('falls back to searching forward when the broker cannot say where history starts', async () => {
    const late = all.slice(300);
    const lateSource = vi.fn(async ({ limit, before }: { limit: number; before?: number }): Promise<CandleResponse> => {
      const eligible = before ? late.filter((c) => c.time < before) : late;
      const candles = eligible.slice(-limit);
      return {
        candles, source: 'capital', sourceSymbol: 'GOLD', hasMore: eligible.length > candles.length, aggregatedFrom: null,
        forming: [], nativeInterval: '1h', live: { kind: 'poll', seconds: 60 }, rejected: 0,
      };
    });
    let view: Candle[] = [];
    const session = new ReplaySession('XAUUSD', '1h', {
      onReset: (c) => { view = [...c]; },
      onMerge: (c) => { view = [...c]; },
      onUpdate: (_c, list) => { view = [...list]; },
      onInfo: () => undefined,
    }, lateSource, () => all.at(-1)!.time + 7200, async () => null);
    await session.load(all[10].time + 1800);
    expect(view[0].time).toBe(late[0].time);
  });

  it('loads older history when the chart is scrolled back, still without the future', async () => {
    let view: Candle[] = [];
    let merges = 0;
    const session = new ReplaySession('BTCUSD', '1h', {
      onReset: (c) => { view = [...c]; },
      onMerge: (c) => { view = [...c]; merges += 1; },
      onUpdate: (_c, list) => { view = [...list]; },
      onInfo: () => undefined,
    }, source, () => all.at(-1)!.time + 7200);
    const now = all[900].time + 1800; // bar 900 is still forming
    await session.load(now);
    const loaded = view.length;
    expect(view.at(-1)!.time).toBe(all[899].time);
    expect(view[0].time).toBeGreaterThan(all[0].time);

    await session.loadOlder();
    expect(merges).toBe(1);
    expect(view.length).toBeGreaterThan(loaded);
    expect(view.at(-1)!.time).toBe(all[899].time);
    expect(view.every((c, i) => i === 0 || c.time > view[i - 1].time)).toBe(true);
    // The next step forward still reveals exactly the following bar.
    session.seek((await session.nextTime())!);
    expect(session.last!.time).toBe(all[900].time);

    // Scrolling back until the start of history stops asking.
    for (let i = 0; i < 10; i += 1) await session.loadOlder();
    expect(view[0].time).toBe(all[0].time);
    const calls = source.mock.calls.length;
    await session.loadOlder();
    expect(source.mock.calls.length).toBe(calls);
  });

  it('fills practice trades pessimistically', () => {
    const long = { side: 'long' as const, stop: 95, target: 110 };
    expect(checkExit(long, { ...bar(0, 100), high: 120, low: 90 })).toEqual({ price: 95, reason: 'stop' });
    expect(checkExit(long, { ...bar(0, 100), open: 112, high: 113, low: 111 })).toEqual({ price: 112, reason: 'target' });
    expect(checkExit(long, { ...bar(0, 100), high: 101, low: 99 })).toBeNull();
    expect(validBracket(long, 100)).toBe(true);
    expect(validBracket({ ...long, stop: 101 }, 100)).toBe(false);
  });
});

describe('trading journal', () => {
  const entry = (patch: Partial<JournalEntry>): JournalEntry => ({
    id: 'j', symbol: 'EURUSD', side: 'long', openedAt: 0, closedAt: 60, entry: 100, stop: 90, target: null, exit: 120,
    size: 1, setup: '', notes: '', source: 'manual', ...patch,
  });
  it('counts results in R', () => {
    const stats = journalStats([entry({}), entry({ side: 'short', stop: 110, exit: 110 }), entry({ exit: null }), entry({ stop: null, exit: 130 })]);
    expect(stats).toMatchObject({ trades: 3, open: 1, wins: 2, losses: 1, totalR: 1, averageR: 0.5, profitFactorR: 2 });
  });
  it('exports notes safely', () => {
    expect(journalToCsv([entry({ notes: '=HYPERLINK("x")' })])).toContain(`"'=HYPERLINK(""x"")"`);
  });
});

describe('screener', () => {
  const candles = fixture.candles as Candle[];
  it('computes values and applies filters', () => {
    const up = screenValues(Array.from({ length: 260 }, (_, i) => bar(i, 100 + i)));
    expect(up.rsi).toBe(100);
    expect(up.sma200).toBeGreaterThan(0);
    expect(ratingLabel(up.rating)).toMatch(/buy/i);
    expect(passes(up, [{ field: 'rsi', op: '>', value: 70 }, { field: 'sma50', op: '>', value: 0 }])).toBe(true);
    expect(passes(screenValues(candles.slice(0, 30)), [{ field: 'sma200', op: '<', value: 1000 }])).toBe(false);
  });

  it('waits for rate limits, reports failures and stops when cancelled', async () => {
    let limited = true;
    const waits: number[] = [];
    const rows: string[] = [];
    const failures: string[] = [];
    await scanMarkets({
      symbols: ['BTCUSD', 'ETHUSD', 'AAPL'], timeframe: '1h', signal: new AbortController().signal,
      fetch: async ({ symbol }) => {
        if (symbol === 'AAPL') throw new MarketError('unsupported', 'not offered');
        if (symbol === 'BTCUSD' && limited) {
          limited = false;
          throw new MarketError('rate_limited', 'slow down', 5);
        }
        return { candles, source: 'binance', sourceSymbol: symbol, hasMore: false, aggregatedFrom: null, forming: [], nativeInterval: '1h', live: { kind: 'poll', seconds: 60 }, rejected: 0 };
      },
      wait: async (ms) => { waits.push(ms); },
      onRow: (r) => rows.push(r.symbol),
      onFailure: (s) => failures.push(s),
      onProgress: () => undefined,
    });
    expect(rows.sort()).toEqual(['BTCUSD', 'ETHUSD']);
    expect(failures).toEqual(['AAPL']);
    expect(waits).toEqual([5250]);
    const cancelled = new AbortController();
    cancelled.abort();
    const fetch = vi.fn();
    await scanMarkets({ symbols: ['BTCUSD'], timeframe: '1h', signal: cancelled.signal, fetch, onRow: () => undefined, onFailure: () => undefined, onProgress: () => undefined });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('script output on a chart that moved back in time', () => {
  it('draws only the bars the chart has', () => {
    expect(barsThrough([10, 20, 30], 20)).toBe(2);
    expect(barsThrough([10, 20, 30], 25)).toBe(2);
    expect(barsThrough([10, 20, 30], 99)).toBe(3);
    expect(barsThrough([10, 20, 30], -Infinity)).toBe(0);
    expect(barsThrough([], 20)).toBe(0);
  });
});

describe('tester settings and markers', () => {
  it('leaves empty fields to the script and converts pips', () => {
    expect(brokerSettings(EMPTY_FORM, 0.0001)).toEqual({});
    const settings = brokerSettings({ ...EMPTY_FORM, sizing: 'risk', spread: '1.5', leverage: '0', from: '2024-01-02', to: '2024-01-02' }, 0.0001);
    expect(settings).toMatchObject({ sizing: 'risk', sizeValue: 1, from: 1704153600, to: 1704239999 });
    expect(settings.spread).toBeCloseTo(0.00015);
    expect(settings.leverage).toBeUndefined();
  });
  it('marks entries and exits on the bars they happened', () => {
    const base = { id: 1, entryId: 'L', side: 'long' as const, qty: 1, entryTime: 10, entryPrice: 1, exitTime: 20, exitPrice: 2, pnl: 1, pnlPercent: 1, commission: 0, bars: 1, runUp: 1, drawdown: 0 };
    expect(tradeMarkers([{ ...base, reason: 'target' }], [10, 20]).map((s) => [s.index, s.style])).toEqual([[0, 'arrowup'], [1, 'cross']]);
    expect(tradeMarkers([{ ...base, reason: 'end' }], [10, 20])).toHaveLength(1);
  });
});

describe('drawing text layout', () => {
  it('places and wraps text', () => {
    expect(wrapText('one two three', 7, (s) => s.length)).toEqual(['one two', 'three']);
    expect(alignInRect({ x: 0, y: 0 }, { x: 100, y: 50 }, 20, 10, 'left', 'top')).toMatchObject({ cx: 16, cy: 9 });
    // Text stays upright however the line was drawn.
    expect(alignOnSegment({ x: 100, y: 0 }, { x: 0, y: 0 }, 20, 10, 'left', 'top')).toMatchObject({ cx: 16, cy: -8, angle: 0 });
  });
});
