import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bridgeCategory, decodeKey, formatReply, parseResult, parseSync, resolveClock, symbolKey, toAppBar,
} from '@/lib/market/bridge/protocol';
import { getProvider, providerUsable, unusableReason } from '@/lib/market/providers/registry';
import { mt } from '@/lib/market/providers/mt';
import { resetBridgeAccess } from '@/lib/market/server/bridgeAccess';
import {
  bridgeMarkets, bridgeStatuses, bridgeStream, ingestResult, ingestSync, resetBridgeHub,
} from '@/lib/market/server/bridgeHub';
import { clearMarketCaches, getCandles } from '@/lib/market/server/service';
import { POST as resultRoute } from '@/app/api/bridge/result/route';
import { POST as syncRoute } from '@/app/api/bridge/sync/route';
import { findSymbol, registerMarkets } from '@/lib/market/symbols';
import { requireTimeframe } from '@/lib/market/timeframes';
import type { StreamEvent } from '@/lib/market/providers/types';

const TOKEN = 'test-token-0123456789abcdef';
// Tuesday 2025-07-01 12:00:00 UTC, in northern summer (New York on daylight time).
const SUMMER = Date.UTC(2025, 6, 1, 12) / 1000;
const WINTER = Date.UTC(2025, 0, 14, 12) / 1000;

const hello = (name = 'exness', zone = 'UTC', offset: number | string = 0) =>
  `H|1|${name}|MT5|Exness Technologies Ltd|Exness-MT5Real8|${zone}|${offset}`;
const symbols = [
  'S|XAUUSDm|2|2640.50|Metals\\XAUUSDm|Gold vs US Dollar',
  'S|EURUSDm|5|1.0500|Forex\\Majors\\EURUSDm|Euro vs US Dollar',
  'S|#AAPL|2||Stocks\\#AAPL|Apple Inc | CFD',
].join('\n');
const bar = (time: number, o: number, h: number, l: number, c: number, v = 10) => `B|${time}|${o}|${h}|${l}|${c}|${v}`;
const tasksOf = (reply: string) => reply.split('\n').filter((l) => l.startsWith('T|')).map((l) => {
  const [, id, symbol, tf, before, count] = l.split('|');
  return { id, symbol, tf, before: Number(before), count: Number(count) };
});
const later = () => new Promise((resolve) => setTimeout(resolve, 15));

/** Plays the Expert Advisor: syncs, then answers whatever history the app asked for. */
async function answer(name: string, rows: (task: ReturnType<typeof tasksOf>[number]) => string, sync = hello(name)) {
  await later();
  const tasks = tasksOf(ingestSync(sync));
  for (const task of tasks) ingestResult(name, task.id, rows(task));
  return tasks;
}

beforeEach(() => {
  process.env.MT_BRIDGE_TOKEN = TOKEN;
  resetBridgeHub();
  resetBridgeAccess();
  clearMarketCaches();
});
afterEach(() => {
  vi.useRealTimers();
  delete process.env.MT_BRIDGE_TOKEN;
  delete process.env.DISABLE_MT;
});

describe('bridge protocol', () => {
  it('reads a sync and counts what it cannot read, instead of guessing', () => {
    const message = parseSync([
      hello('exness'), symbols,
      'Q|XAUUSDm|1751371200|2650.10|2650.40',
      'Q|BAD|x|1|1',
      'L|XAUUSDm|M1|1751371200|1|2|0.5|1.5|9',
      'L|XAUUSDm|M2|1751371200|1|2|0.5|1.5|9',
      'L|XAUUSDm|M1|1751371200|1|2|-3|1.5|9',
      'Z|what', '',
    ].join('\r\n'));
    expect(message.hello).toMatchObject({ name: 'exness', platform: 'MT5', company: 'Exness Technologies Ltd', timezone: 'UTC', offset: 0 });
    expect(message.symbols?.map((s) => s.symbol)).toEqual(['XAUUSDm', 'EURUSDm', '#AAPL']);
    expect(message.symbols?.[2]).toMatchObject({ prevClose: null, description: 'Apple Inc CFD' });
    expect(message.symbols?.[0]).toMatchObject({ digits: 2, prevClose: 2640.5, path: 'Metals\\XAUUSDm' });
    expect(message.quotes).toEqual([{ symbol: 'XAUUSDm', time: 1751371200, bid: 2650.1, ask: 2650.4 }]);
    expect(message.bars).toHaveLength(1);
    expect(message.rejected).toBe(4);
  });

  it('refuses a header from another version, a bad name or an unknown platform', () => {
    expect(parseSync('H|2|exness|MT5|a|b|UTC|0').hello).toBeNull();
    expect(parseSync('H|1|bad name|MT5|a|b|UTC|0').hello).toBeNull();
    expect(parseSync('H|1|exness|MT6|a|b|UTC|0').hello).toBeNull();
    expect(parseSync(hello('x', 'auto', '?')).hello).toMatchObject({ offset: null, timezone: 'auto' });
    expect(parseSync(hello()).symbols).toBeNull();
  });

  it('trusts a history result only if it was closed with its final line', () => {
    const ok = parseResult([bar(100, 1, 2, 0.5, 1.5), 'B|x|1|1|1|1|1', 'garbage', 'E|1|1|done'].join('\n'));
    expect(ok).toMatchObject({ ok: true, more: true, rejected: 2 });
    expect(ok.bars).toHaveLength(1);
    const cut = parseResult(bar(100, 1, 2, 0.5, 1.5));
    expect(cut.ok).toBe(false);
    expect(cut.message).toContain('cut short');
    expect(parseResult('E|0|0|no history').message).toBe('no history');
  });

  it('writes the reply the terminal reads', () => {
    expect(formatReply({ tasks: [{ id: 'ab', symbol: 'XAUUSDm', tf: 'H1', before: 0, count: 500 }], watches: [{ symbol: 'XAUUSDm', tf: 'M1' }], nextMs: 400 }))
      .toBe('T|ab|XAUUSDm|H1|0|500\nW|XAUUSDm|M1\nN|400\nOK');
  });

  it('turns any terminal symbol into a key that decodes back exactly', () => {
    for (const symbol of ['XAUUSDm', 'EURUSD.r', '#AAPL', 'US30+', 'USTEC_x', 'A_B_C', 'BTC-USD', 'Ünï']) {
      const key = symbolKey('exness', symbol)!;
      expect(key, symbol).toMatch(/^[A-Za-z0-9_.\-]{1,30}$/);
      expect(decodeKey(key)).toEqual({ bridge: 'exness', symbol });
    }
    expect(symbolKey('exness', '#AAPL')).toBe('exness._x23AAPL');
    expect(symbolKey('exness', 'X'.repeat(40))).toBeNull();
    expect(symbolKey('bad.name', 'XAUUSD')).toBeNull();
    expect(decodeKey('nodot')).toBeNull();
  });

  it('files markets by their terminal folder, name and description', () => {
    expect(bridgeCategory('Forex\\Majors\\EURUSDm', 'EURUSDm', 'Euro vs US Dollar')).toBe('forex');
    expect(bridgeCategory('Metals\\XAUUSDm', 'XAUUSDm', 'Gold')).toBe('metals');
    expect(bridgeCategory('Crypto\\BTCUSDm', 'BTCUSDm', 'Bitcoin')).toBe('crypto');
    expect(bridgeCategory('Indices\\US30m', 'US30m', 'Dow Jones')).toBe('indices');
    expect(bridgeCategory('Energies\\USOILm', 'USOILm', 'US Crude Oil')).toBe('commodities');
    expect(bridgeCategory('Stocks\\#AAPL', '#AAPL', 'Apple')).toBe('stocks');
    expect(bridgeCategory('', 'GBPJPY', '')).toBe('forex');
  });
});

describe('the broker’s server clock', () => {
  it('reads UTC servers as they are', () => {
    const clock = resolveClock('UTC', 0);
    expect(clock.toUtc(SUMMER)).toBe(SUMMER);
    expect(resolveClock('auto', 0).name).toBe('UTC');
  });

  it('follows the New York clock change for GMT+2/GMT+3 brokers', () => {
    const clock = resolveClock('auto', 10_800);
    expect(clock.name).toBe('NY+7');
    // Server time is ahead of UTC by 3 hours in summer and 2 in winter.
    expect(clock.offsetAt(SUMMER)).toBe(10_800);
    expect(clock.offsetAt(WINTER)).toBe(7200);
    expect(clock.toUtc(SUMMER + 10_800)).toBe(SUMMER);
    expect(clock.toUtc(WINTER + 7200)).toBe(WINTER);
    expect(clock.toWall(SUMMER)).toBe(SUMMER + 10_800);
    // Winter-measured offsets are the same family.
    expect(resolveClock('auto', 7200).name).toBe('NY+7');
  });

  it('keeps times consistent across the clock change itself', () => {
    const clock = resolveClock('NY+7', null);
    // US clocks went forward at 2025-03-09 07:00 UTC.
    const change = Date.UTC(2025, 2, 9, 7) / 1000;
    for (const utc of [change - 7200, change - 1, change, change + 3600]) {
      expect(clock.toUtc(clock.toWall(utc)), String(utc)).toBe(utc);
    }
    expect(clock.offsetAt(change - 1)).toBe(7200);
    expect(clock.offsetAt(change)).toBe(10_800);
  });

  it('accepts a zone name, and a fixed offset such as India’s +5:30', () => {
    expect(resolveClock('Europe/Athens', null).offsetAt(SUMMER)).toBe(10_800);
    expect(resolveClock('Europe/Athens', null).offsetAt(WINTER)).toBe(7200);
    const india = resolveClock('auto', 19_800);
    expect(india.name).toBe('UTC+5.5');
    expect(india.toUtc(SUMMER + 19_800)).toBe(SUMMER);
    expect(resolveClock('auto', -18_000).toUtc(SUMMER - 18_000)).toBe(SUMMER);
  });

  it('assumes UTC and says so when the offset was never measured, and falls back from a bad zone name', () => {
    const guessed = resolveClock('auto', null);
    expect(guessed).toMatchObject({ name: 'UTC', guessed: true });
    expect(resolveClock('Not/AZone', 0)).toMatchObject({ name: 'UTC', guessed: false });
    expect(resolveClock('UTC', null).guessed).toBe(false);
  });

  it('converts intraday bars, and leaves a daily bar on the server’s own date', () => {
    const clock = resolveClock('NY+7', 10_800);
    const raw = { time: SUMMER + 10_800, open: 1, high: 2, low: 0.5, close: 1.5, volume: 4 };
    expect(toAppBar(raw, 'H1', clock).time).toBe(SUMMER);
    const day = Date.UTC(2025, 6, 1) / 1000;
    expect(toAppBar({ ...raw, time: day }, 'D1', clock).time).toBe(day);
  });
});

describe('a connected terminal', () => {
  it('lists the Market Watch symbols as markets, under the broker’s own names', () => {
    expect(bridgeMarkets()).toEqual([]);
    ingestSync([hello(), symbols].join('\n'));
    const markets = bridgeMarkets();
    expect(markets.map((m) => m.id)).toEqual(['MT:exness.XAUUSDm', 'MT:exness.EURUSDm', 'MT:exness._x23AAPL']);
    expect(markets[0]).toMatchObject({ ticker: 'XAUUSDm', source: 'mt', code: 'exness.XAUUSDm', category: 'metals', precision: 2, name: 'Gold vs US Dollar' });
    expect(markets[0].note).toContain('Exness Technologies Ltd · Exness-MT5Real8 (MT5)');
    expect(markets[2]).toMatchObject({ ticker: '#AAPL', category: 'stocks' });
    registerMarkets(markets);
    expect(findSymbol('MT:exness.XAUUSDm')).toMatchObject({ category: 'metals', source: 'mt' });
    expect(bridgeStatuses()).toEqual([expect.objectContaining({ name: 'exness', online: true, symbols: 3, clock: 'UTC', clockGuessed: false })]);
  });

  it('is gated like a keyed broker and explains how to set it up', () => {
    expect(getProvider('mt')).toBe(mt);
    expect(providerUsable(mt)).toBe(true);
    process.env.MT_BRIDGE_TOKEN = 'too-short';
    expect(mt.isConfigured()).toBe(false);
    expect(unusableReason(mt)).toContain('MT_BRIDGE_TOKEN');
    process.env.MT_BRIDGE_TOKEN = TOKEN;
    process.env.DISABLE_MT = 'true';
    expect(mt.isConfigured()).toBe(false);
  });

  it('serves a chart by asking the terminal for history, and keeps the broker’s own candles', async () => {
    ingestSync([hello(), symbols].join('\n'));
    const pending = getCandles({ symbol: 'MT:exness.XAUUSDm', timeframe: requireTimeframe('1h'), limit: 3 });
    const [task] = await answer('exness', () => [bar(SUMMER - 7200, 1, 2, 0.5, 1.5), bar(SUMMER - 3600, 2, 3, 1, 2.5), bar(SUMMER, 3, 4, 2, 3.5), 'E|1|1|'].join('\n'));
    expect(task).toMatchObject({ symbol: 'XAUUSDm', tf: 'H1', before: 0, count: 3 });
    const response = await pending;
    expect(response).toMatchObject({ source: 'mt', sourceSymbol: 'exness.XAUUSDm', aggregatedFrom: null, nativeInterval: 'H1', live: { kind: 'sse' }, hasMore: true });
    expect(response.candles.map((c) => c.time)).toEqual([SUMMER - 7200, SUMMER - 3600, SUMMER]);
    expect(response.candles[2]).toEqual({ time: SUMMER, open: 3, high: 4, low: 2, close: 3.5, volume: 10 });
  });

  it('works in the broker’s own clock: a GMT+3 terminal gives true UTC bars and is asked in its own time', async () => {
    ingestSync([hello('xm', 'auto', 10_800), symbols].join('\n'));
    const before = SUMMER;
    const pending = getCandles({ symbol: 'MT:xm.EURUSDm', timeframe: requireTimeframe('15m'), limit: 2, before });
    const [task] = await answer('xm', () => [bar(SUMMER + 10_800 - 1800, 1, 2, 0.5, 1.5), bar(SUMMER + 10_800 - 900, 2, 3, 1, 2.5), 'E|1|1|'].join('\n'), hello('xm', 'auto', 10_800));
    // The app asked for bars before 12:00 UTC; the terminal is told 15:00, its own reading.
    expect(task.before).toBe(SUMMER + 10_800);
    const { candles } = await pending;
    expect(candles.map((c) => c.time)).toEqual([SUMMER - 1800, SUMMER - 900]);
  });

  it('dates daily bars by the server’s day and tells the chart how far the server day runs ahead', async () => {
    ingestSync([hello('xm', 'auto', 10_800), symbols].join('\n'));
    const day = Date.UTC(2025, 5, 30) / 1000;
    const pending = getCandles({ symbol: 'MT:xm.XAUUSDm', timeframe: requireTimeframe('1D'), limit: 2 });
    await answer('xm', () => [bar(day, 1, 2, 0.5, 1.5), bar(day + 86_400, 2, 3, 1, 2.5), 'E|1|0|'].join('\n'), hello('xm', 'auto', 10_800));
    const response = await pending;
    expect(response.candles.map((c) => c.time)).toEqual([day, day + 86_400]);
    expect(response.hasMore).toBe(false);
    const expected = resolveClock('NY+7', 10_800).offsetAt(Date.now() / 1000);
    expect(response.sessionShift).toBe(expected);
  });

  it('builds longer timeframes from the terminal’s bars, never asking for ones it was not offered', async () => {
    ingestSync([hello(), symbols].join('\n'));
    const hour = Math.floor(SUMMER / 3600) * 3600;
    const pending = getCandles({ symbol: 'MT:exness.EURUSDm', timeframe: requireTimeframe('2h'), limit: 2 });
    const [task] = await answer('exness', () => Array.from({ length: 8 }, (_, i) => bar(hour - (7 - i) * 3600, 1 + i, 2 + i, 0.5 + i, 1.5 + i)).concat('E|1|1|').join('\n'));
    expect(task.tf).toBe('H1');
    const response = await pending;
    expect(response.aggregatedFrom).toBe('1h');
    expect(response.candles.every((c) => c.time % 7200 === 0)).toBe(true);
    await expect(mt.fetchBars({ symbol: 'exness.EURUSDm', interval: 'W1', limit: 5 })).rejects.toMatchObject({ code: 'unsupported' });
  });

  it('reports a read the terminal could not do, and a terminal that never answers', async () => {
    ingestSync([hello(), symbols].join('\n'));
    const failing = getCandles({ symbol: 'MT:exness.XAUUSDm', timeframe: requireTimeframe('1h'), limit: 3 });
    const caught = failing.catch((e) => e);
    await answer('exness', () => 'E|0|0|history is not synchronised');
    expect(await caught).toMatchObject({ code: 'upstream', message: expect.stringContaining('history is not synchronised') });

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const silent = mt.fetchBars({ symbol: 'exness.XAUUSDm', interval: 'H1', limit: 3 }).catch((e) => e);
    await vi.advanceTimersByTimeAsync(21_000);
    expect(await silent).toMatchObject({ code: 'upstream', message: expect.stringContaining('not connected') });
  });

  it('says clearly when the terminal is closed, the market is unknown, or nothing was sent', async () => {
    await expect(mt.fetchBars({ symbol: 'exness.XAUUSDm', interval: 'H1', limit: 3 })).rejects.toMatchObject({ code: 'upstream', message: expect.stringContaining('“exness” is not connected') });
    ingestSync([hello(), symbols].join('\n'));
    await expect(mt.fetchBars({ symbol: 'exness.NOPE', interval: 'H1', limit: 3 })).rejects.toMatchObject({ code: 'unsupported', message: expect.stringContaining('Market Watch') });
    await expect(mt.fetchBars({ symbol: 'nodot', interval: 'H1', limit: 3 })).rejects.toMatchObject({ code: 'bad_request' });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 20_000);
    await expect(mt.fetchBars({ symbol: 'exness.XAUUSDm', interval: 'H1', limit: 3 })).rejects.toMatchObject({ code: 'upstream' });
  });

  it('ignores a result nobody asked for', () => {
    ingestSync([hello(), symbols].join('\n'));
    expect(() => ingestResult('exness', 'aabbccddeeff', bar(1, 1, 1, 1, 1))).not.toThrow();
    expect(() => ingestResult('nobody', 'aabbccddeeff', 'E|1|0|')).not.toThrow();
  });

  it('asks the terminal to keep sending bars for markets being watched', async () => {
    ingestSync([hello(), symbols].join('\n'));
    const pending = mt.fetchBars({ symbol: 'exness.XAUUSDm', interval: 'M5', limit: 2 });
    const reply = ingestSync(hello());
    expect(reply).toContain('W|XAUUSDm|M5');
    expect(reply).toMatch(/\nN\|\d+\nOK$/);
    const [task] = tasksOf(reply);
    ingestResult('exness', task.id, `${bar(SUMMER, 1, 2, 0.5, 1.5)}\nE|1|0|`);
    await pending;
  });

  it('quotes from the latest prices, with the change from the previous daily close', async () => {
    ingestSync([hello(), symbols, `Q|XAUUSDm|${Math.floor(Date.now() / 1000)}|2650.10|2650.40`].join('\n'));
    const quotes = await mt.fetchQuotes([
      { id: 'MT:exness.XAUUSDm', code: 'exness.XAUUSDm' }, { id: 'MT:exness.EURUSDm', code: 'exness.EURUSDm' }, { id: 'MT:ghost.XAUUSDm', code: 'ghost.XAUUSDm' },
    ]);
    expect(quotes[0]).toMatchObject({ price: 2650.1, bid: 2650.1, ask: 2650.4, source: 'mt' });
    expect(quotes[0].change).toBeCloseTo(9.6, 6);
    expect(quotes[0].changePercent).toBeCloseTo((9.6 / 2640.5) * 100, 6);
    expect(quotes[1]).toMatchObject({ price: null, error: 'No price yet' });
    expect(quotes[2]).toMatchObject({ price: null, error: 'No price yet' });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 30_000);
    expect((await mt.fetchQuotes([{ id: 'MT:exness.XAUUSDm', code: 'exness.XAUUSDm' }]))[0].error).toBe('Terminal not connected');
  });

  it('streams live bars and prices, sends each change once, and ends with the terminal', async () => {
    ingestSync([hello(), symbols].join('\n'));
    const abort = new AbortController();
    const stream = bridgeStream('exness.XAUUSDm', 'M1', abort.signal);
    expect((await stream.next()).value).toBe('heartbeat');
    const now = Math.floor(Date.now() / 1000);
    const live = [`L|XAUUSDm|M1|${now - (now % 60)}|2650|2651|2649|2650.5|12`, `Q|XAUUSDm|${now}|2650.5|2650.8`].join('\n');
    const reply = ingestSync([hello(), live].join('\n'));
    expect(reply).toContain('W|XAUUSDm|M1');
    const events: StreamEvent[] = [];
    for (let i = 0; i < 2; i += 1) events.push((await stream.next()).value as StreamEvent);
    expect(events).toContainEqual({ bar: { time: now - (now % 60), open: 2650, high: 2651, low: 2649, close: 2650.5, volume: 12 } });
    expect(events).toContainEqual({ tick: { time: now, price: 2650.5, bid: 2650.5, ask: 2650.8 } });
    // The same bar again is not sent again; a changed one is.
    ingestSync([hello(), live.split('\n')[0]].join('\n'));
    ingestSync([hello(), live.split('\n')[0].replace('|2650.5|12', '|2650.9|13')].join('\n'));
    const next = (await stream.next()).value as StreamEvent;
    expect(next).toMatchObject({ bar: { close: 2650.9, volume: 13 } });
    abort.abort();
    expect((await stream.next()).done).toBe(true);
  });
});

describe('the bridge routes', () => {
  const request = (path: string, body: string, token: string | null = TOKEN) =>
    new Request(`http://localhost${path}`, { method: 'POST', headers: token === null ? {} : { 'x-bridge-token': token }, body });

  it('accepts a sync from the terminal and answers in the terminal’s format', async () => {
    const response = await syncRoute(request('/api/bridge/sync', [hello(), symbols].join('\n')));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/plain');
    expect(await response.text()).toMatch(/^N\|\d+\nOK$/);
    expect(bridgeMarkets()).toHaveLength(3);
  });

  it('refuses a missing or wrong token, and a server with no token set', async () => {
    expect((await syncRoute(request('/api/bridge/sync', hello(), null))).status).toBe(403);
    expect((await syncRoute(request('/api/bridge/sync', hello(), 'x'.repeat(26)))).status).toBe(403);
    expect(bridgeMarkets()).toEqual([]);
    delete process.env.MT_BRIDGE_TOKEN;
    expect((await syncRoute(request('/api/bridge/sync', hello()))).status).toBe(503);
  });

  it('turns an address away after repeated wrong tokens, even if the next one is right', async () => {
    for (let i = 0; i < 20; i += 1) await syncRoute(request('/api/bridge/sync', hello(), 'wrong-token-wrong-token-1'));
    const locked = await syncRoute(request('/api/bridge/sync', hello()));
    expect(locked.status).toBe(429);
    expect(locked.headers.get('retry-after')).toBeTruthy();
  });

  it('refuses a body that is too large, and a sync with no header line', async () => {
    expect((await syncRoute(request('/api/bridge/sync', 'S|X|2|1|a|b\n'.repeat(300_000)))).status).toBe(400);
    expect((await syncRoute(request('/api/bridge/sync', 'Q|XAUUSDm|1|1|1'))).status).toBe(400);
  });

  it('takes a result only for a well-formed terminal name and request id', async () => {
    ingestSync([hello(), symbols].join('\n'));
    const pending = mt.fetchBars({ symbol: 'exness.XAUUSDm', interval: 'H1', limit: 2 });
    const [task] = tasksOf(ingestSync(hello()));
    expect((await resultRoute(request('/api/bridge/result?bridge=exness&id=nonsense', 'E|1|0|'))).status).toBe(400);
    expect((await resultRoute(request('/api/bridge/result?bridge=bad.name&id=aabbccddeeff', 'E|1|0|'))).status).toBe(400);
    expect((await resultRoute(request(`/api/bridge/result?bridge=exness&id=${task.id}`, 'E|1|0|', 'x'.repeat(26)))).status).toBe(403);
    const ok = await resultRoute(request(`/api/bridge/result?bridge=exness&id=${task.id}`, `${bar(SUMMER, 1, 2, 0.5, 1.5)}\nE|1|0|`));
    expect(ok.status).toBe(200);
    expect((await pending).bars).toHaveLength(1);
  });
});
