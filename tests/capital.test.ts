/**
 * Capital.com is tested against a local stand-in that follows its published
 * request and message formats. This does not prove the live service behaves the
 * same way; `npm run check:providers` does that with your own key.
 */
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocketServer, type WebSocket as ServerSocket } from 'ws';
import { GET as searchRoute } from '@/app/api/market/search/route';
import { GET as streamRoute } from '@/app/api/market/stream/route';
import { capitalCategory, decimalsOf, parseCapitalMessage, parseCapitalPrices, tradingDay } from '@/lib/market/capital/protocol';
import { capital, resetCapital } from '@/lib/market/providers/capital';
import { clearCatalogue, resolveMarkets, searchMarkets } from '@/lib/market/server/catalogue';
import { clearMarketCaches, getCandles, getHistoryStart, getQuotes } from '@/lib/market/server/service';
import { findSymbol } from '@/lib/market/symbols';
import { requireTimeframe } from '@/lib/market/timeframes';

const DAY = 86_400;
const at = (iso: string) => Date.parse(iso.length > 10 ? iso : `${iso}T00:00:00Z`) / 1000;
const NOW = at('2026-11-27T12:00:00Z');
const stamp = (time: number) => new Date(time * 1000).toISOString().slice(0, 19);

interface Call { method: string; url: URL; headers: Record<string, string>; body?: any }

/** The REST side: sign-in, prices and market details. */
const server = {
  calls: [] as Call[],
  logins: 0,
  refuse: false,
  rejects: '',
  expired: false,
  first: at('2024-01-01'),
};

const price = (value: number) => ({ bid: value, ask: value + 0.0002 });

/** A forex day in this stand-in opens at 22:00 UTC the evening before. */
function priceRows(resolution: string, from: number, to: number, max: number) {
  const step = ({ MINUTE: 60, HOUR: 3600, DAY, WEEK: 7 * DAY } as Record<string, number>)[resolution];
  const offset = resolution === 'DAY' ? -2 * 3600 : 0;
  const rows = [];
  for (let t = Math.floor((to - offset) / step) * step + offset; t >= from && t >= server.first && rows.length < max; t -= step) {
    const tradingDate = new Date((t + 3 * 3600) * 1000).getUTCDay();
    if (tradingDate === 0 || tradingDate === 6) continue;
    const base = 1 + ((t / step) % 100) / 1000;
    rows.push({
      snapshotTimeUTC: stamp(t), openPrice: price(base), highPrice: price(base + 0.002),
      lowPrice: price(base - 0.002), closePrice: price(base + 0.001), lastTradedVolume: 7,
    });
  }
  return rows.reverse();
}

const MARKETS = [
  { epic: 'EURUSD', instrumentName: 'EUR/USD', instrumentType: 'CURRENCIES', tickSize: 0.00001, bid: 1.1, offer: 1.1002, netChange: 0.001, percentageChange: 0.09 },
  { epic: 'GOLD', instrumentName: 'Gold', instrumentType: 'COMMODITIES', tickSize: 0.01, bid: 2600, offer: 2600.5, netChange: -3, percentageChange: -0.11 },
  { epic: 'TSLA', instrumentName: 'Tesla Inc', instrumentType: 'SHARES', tickSize: 0.01, bid: 250, offer: 250.2, netChange: 1, percentageChange: 0.4 },
  { epic: 'PLTR', instrumentName: 'Palantir', instrumentType: 'SHARES', bid: 20.125, offer: 20.2 },
];

function fakeFetch(input: string, init: RequestInit = {}) {
  const url = new URL(input);
  const headers = (init.headers ?? {}) as Record<string, string>;
  const call: Call = { method: init.method ?? 'GET', url, headers, body: init.body ? JSON.parse(String(init.body)) : undefined };
  server.calls.push(call);
  if (url.pathname === '/api/v1/session') {
    if (server.refuse) return Response.json({ errorCode: 'error.invalid.details' }, { status: 401 });
    server.logins += 1;
    server.expired = false;
    return Response.json({}, { headers: { CST: `cst-${server.logins}`, 'X-SECURITY-TOKEN': `sec-${server.logins}` } });
  }
  if (server.expired) return Response.json({ errorCode: 'error.security.token-invalid' }, { status: 401 });
  if (url.pathname === '/api/v1/markets') {
    const epics = url.searchParams.get('epics')?.split(',');
    if (!epics) return Response.json({ markets: MARKETS });
    if (server.rejects && epics.includes(server.rejects)) {
      return Response.json({ errorCode: 'error.not-found.epic' }, { status: 404 });
    }
    // Asked by epic, Capital.com answers with details, not flat rows.
    return Response.json({
      marketDetails: MARKETS.filter((m) => epics.includes(m.epic)).map(({ epic, instrumentName, instrumentType, ...snapshot }) => ({
        instrument: { epic, name: instrumentName, type: instrumentType }, dealingRules: {}, snapshot,
      })),
    });
  }
  const epic = url.pathname.split('/').pop()!;
  if (epic === 'NOPE') return Response.json({ errorCode: 'error.not-found.epic' }, { status: 404 });
  const q = url.searchParams;
  const from = q.get('from') ? at(`${q.get('from')}Z`) : 0;
  const to = q.get('to') ? at(`${q.get('to')}Z`) : NOW;
  const rows = priceRows(q.get('resolution')!, from, to, Number(q.get('max')));
  if (!rows.length) return Response.json({ errorCode: 'error.prices.not-found' }, { status: 404 });
  return Response.json({ prices: rows });
}

/** The websocket side. */
let sockets: WebSocketServer;
let clients: ServerSocket[] = [];
let received: any[] = [];

beforeEach(async () => {
  Object.assign(server, { calls: [], logins: 0, refuse: false, expired: false, rejects: '', first: at('2024-01-01') });
  clients = [];
  received = [];
  sockets = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise((resolve) => sockets.once('listening', resolve));
  sockets.on('connection', (socket) => {
    clients.push(socket);
    socket.on('message', (data) => received.push(JSON.parse(String(data))));
  });
  vi.stubEnv('CAPITAL_API_KEY', 'key-123');
  vi.stubEnv('CAPITAL_IDENTIFIER', 'me@example.com');
  vi.stubEnv('CAPITAL_API_PASSWORD', 'secret-pass');
  vi.stubEnv('CAPITAL_ENV', 'demo');
  vi.stubEnv('CAPITAL_API_URL', 'https://capital.test');
  vi.stubEnv('CAPITAL_STREAM_URL', `ws://127.0.0.1:${(sockets.address() as AddressInfo).port}`);
  vi.stubEnv('DISABLE_DERIV', 'true');
  vi.stubEnv('DISABLE_BINANCE', 'true');
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) => Promise.resolve(fakeFetch(input, init)));
  clearMarketCaches();
  clearCatalogue();
  resetCapital();
});

afterEach(async () => {
  resetCapital();
  for (const socket of clients) socket.terminate();
  await new Promise((resolve) => sockets.close(resolve));
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const request = (tf: string, limit: number, extra = {}) =>
  ({ symbol: 'CAPITAL:EURUSD', timeframe: requireTimeframe(tf), limit, ...extra });
const priceCalls = () => server.calls.filter((c) => c.url.pathname.startsWith('/api/v1/prices/'));
const until = async (done: () => boolean) => {
  for (let i = 0; i < 200 && !done(); i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  expect(done()).toBe(true);
};

describe('formats', () => {
  it('reads bid prices and dates daily bars by trading day', () => {
    const row = { snapshotTimeUTC: '2026-11-25T22:00:00', openPrice: price(1), highPrice: price(2), lowPrice: price(0.5), closePrice: price(1.5), lastTradedVolume: 3 };
    expect(parseCapitalPrices([row], 'HOUR')).toEqual([{ time: at('2026-11-25T22:00:00Z'), open: 1, high: 2, low: 0.5, close: 1.5, volume: 3 }]);
    expect(parseCapitalPrices([row], 'DAY')[0].time).toBe(at('2026-11-26'));
    expect(tradingDay(at('2026-11-26T00:00:00Z'))).toBe(at('2026-11-26'));
  });
  it('reads quotes and bid candles from the stream, ignoring ask candles', () => {
    expect(parseCapitalMessage(JSON.stringify({ destination: 'quote', payload: { epic: 'GOLD', bid: 2, ofr: 3, timestamp: 5_000_000_000_000 } })))
      .toMatchObject({ kind: 'quote', epic: 'GOLD', tick: { time: 5_000_000_000, bid: 2, ask: 3 } });
    const bar = { epic: 'GOLD', resolution: 'MINUTE', priceType: 'bid', t: 120_000_000_000, o: 1, h: 2, l: 0.5, c: 1.5 };
    expect(parseCapitalMessage(JSON.stringify({ destination: 'ohlc.event', payload: bar }))).toMatchObject({ kind: 'bar', bar: { open: 1, close: 1.5 } });
    expect(parseCapitalMessage(JSON.stringify({ destination: 'ohlc.event', payload: { ...bar, priceType: 'ask' } }))).toBeNull();
    expect(parseCapitalMessage('nonsense')).toBeNull();
  });
  it('classifies instruments and price steps', () => {
    expect([capitalCategory('CURRENCIES', 'X'), capitalCategory('COMMODITIES', 'GOLD'), capitalCategory('COMMODITIES', 'CORN'), capitalCategory('SHARES', 'X')])
      .toEqual(['forex', 'metals', 'commodities', 'stocks']);
    expect([decimalsOf(0.00001), decimalsOf(0.01), decimalsOf(1), decimalsOf(0)]).toEqual([5, 2, 0, null]);
  });
});

describe('session', () => {
  it('signs in once with the key, then sends the session tokens', async () => {
    await Promise.all([getCandles(request('1h', 20)), getCandles(request('1m', 20))]);
    expect(server.logins).toBe(1);
    const login = server.calls[0];
    expect(login.headers['X-CAP-API-KEY']).toBe('key-123');
    expect(login.body).toEqual({ identifier: 'me@example.com', password: 'secret-pass', encryptedPassword: false });
    expect(priceCalls()[0].headers).toMatchObject({ CST: 'cst-1', 'X-SECURITY-TOKEN': 'sec-1' });
    expect(priceCalls()[0].headers['X-CAP-API-KEY']).toBeUndefined();
  });
  it('signs in again when the session has ended', async () => {
    await getCandles(request('1h', 20));
    server.expired = true;
    await getCandles(request('1m', 20));
    expect(server.logins).toBe(2);
  });
  it('reports a refused sign-in without repeating the secrets, and pauses', async () => {
    server.refuse = true;
    const error = await getCandles(request('1h', 20)).catch((e) => e);
    expect(error).toMatchObject({ code: 'forbidden', message: expect.stringContaining('CAPITAL_API_PASSWORD') });
    expect(error.message).not.toMatch(/secret-pass|key-123/);
    await expect(getCandles(request('1m', 20))).rejects.toMatchObject({ code: 'forbidden' });
    expect(server.calls).toHaveLength(1);
  });
  it('is not used on a public deployment without the site password', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    await expect(getCandles(request('1h', 5))).rejects.toMatchObject({ code: 'not_configured' });
    expect(server.calls).toEqual([]);
  });
});

describe('history', () => {
  it('reads the newest bars, then older windows without gaps', async () => {
    const first = await getCandles(request('1h', 100));
    expect(first).toMatchObject({ source: 'capital', sourceSymbol: 'EURUSD', live: { kind: 'sse' } });
    expect(priceCalls()[0].url.searchParams.get('max')).toBe('100');
    expect(priceCalls()[0].url.searchParams.get('from')).toBeNull();
    const older = await getCandles(request('1h', 100, { before: first.candles[0].time }));
    const window = priceCalls()[1].url.searchParams;
    expect(window.get('to')).toBe(stamp(first.candles[0].time - 1));
    expect(older.candles.at(-1)!.time).toBe(first.candles[0].time - 3600);
  });
  it('builds a whole monthly history from daily bars back to its start', async () => {
    server.first = at('2019-03-01');
    const result = await getCandles(request('1M', 600));
    expect(result.aggregatedFrom).toBe('1D');
    expect(result.candles[0].time).toBe(at('2019-03-01'));
    expect(result.candles.at(-1)!.time).toBe(at('2026-11-01'));
    expect(result.candles).toHaveLength(93);
    expect(result.hasMore).toBe(false);
    expect(result.sessionShift).toBe(3 * 3600);
  });
  it('loads all weekly bars on the first page', async () => {
    server.first = at('1990-01-01');
    const result = await getCandles(request('1W', 600));
    expect(result.candles[0].time).toBeLessThan(at('1990-02-01'));
    expect(result.candles.length).toBeGreaterThan(1900);
  });
  it('finds where a resolution starts in a handful of requests', async () => {
    server.first = at('2021-06-09');
    const before = priceCalls().length;
    const start = await capital.earliestBar!('EURUSD', 'HOUR');
    // Within the probe window of the first bar, and far fewer requests than paging back.
    expect(start).toBeGreaterThanOrEqual(at('2021-06-09'));
    expect(start!).toBeLessThan(at('2021-06-09') + 15 * DAY);
    expect(priceCalls().length - before).toBeLessThan(25);
  });
  it('reports a timeframe’s start and caches it', async () => {
    server.first = at('2022-02-01');
    const tf = requireTimeframe('1h');
    const one = await getHistoryStart('CAPITAL:EURUSD', tf);
    const calls = priceCalls().length;
    const two = await getHistoryStart('CAPITAL:EURUSD', tf);
    expect(one).not.toBeNull();
    expect(two).toBe(one);
    expect(priceCalls().length).toBe(calls);
  });
  it('says when a market is not offered', async () => {
    await expect(capital.fetchBars({ symbol: 'NOPE', interval: 'HOUR', limit: 10 })).rejects.toMatchObject({ code: 'unsupported' });
  });
});

describe('quotes and market lists', () => {
  it('prices several markets in one request', async () => {
    const quotes = await getQuotes(['CAPITAL:EURUSD', 'CAPITAL:XAUUSD', 'CAPITAL:MSFT']);
    expect(quotes.map((q) => [q.symbol, q.price])).toEqual([['CAPITAL:EURUSD', 1.1], ['CAPITAL:XAUUSD', 2600], ['CAPITAL:MSFT', null]]);
    expect(quotes[1]).toMatchObject({ ask: 2600.5, changePercent: -0.11, source: 'capital' });
    expect(server.calls.filter((c) => c.url.pathname === '/api/v1/markets')).toHaveLength(1);
  });
  it('keeps pricing the other markets when one code is refused', async () => {
    server.rejects = 'MSFT';
    const quotes = await getQuotes(['CAPITAL:EURUSD', 'CAPITAL:XAUUSD', 'CAPITAL:MSFT', 'CAPITAL:TSLA']);
    expect(quotes.map((q) => q.price)).toEqual([1.1, 2600, null, 250]);
    expect(quotes[2].error).toBe('Not offered by Capital.com');
  });
  it('finds everything Capital.com lists, keeping familiar names for built-in markets', async () => {
    const gold = await searchMarkets({ query: 'gold', category: 'all', source: 'capital', limit: 20 });
    expect(gold.markets.map((m) => m.id)).toEqual(['CAPITAL:XAUUSD']);
    const extra = await searchMarkets({ query: 'palantir', category: 'all', source: 'all', limit: 20 });
    expect(extra.markets[0]).toMatchObject({ id: 'CAPITAL:PLTR', code: 'PLTR', category: 'stocks', precision: 3 });
    // Built-in markets Capital.com does not list drop out.
    const apple = await searchMarkets({ query: 'AAPL', category: 'all', source: 'capital', limit: 20 });
    expect(apple.markets).toEqual([]);
    expect(findSymbol('CAPITAL:PLTR')).toMatchObject({ pending: true });
    expect(await resolveMarkets(['CAPITAL:PLTR'])).toMatchObject([{ id: 'CAPITAL:PLTR', precision: 3 }]);
  });
  it('explains why a broker’s markets are missing', async () => {
    vi.stubEnv('CAPITAL_API_KEY', '');
    const response = await searchRoute(new Request('http://local/api/market/search?q=gold&source=capital'));
    const body = await response.json();
    expect(body.markets).toEqual([]);
    expect(body.sources[0]).toMatchObject({ id: 'capital', usable: false, message: expect.stringContaining('CAPITAL_API_KEY') });
  });
});

describe('live stream', () => {
  const send = (destination: string, payload: object) => clients[0].send(JSON.stringify({ status: 'OK', destination, payload }));

  it('subscribes with the session tokens and relays only the chosen market', async () => {
    const abort = new AbortController();
    const stream = capital.stream!('EURUSD', 'MINUTE', abort.signal);
    expect((await stream.next()).value).toBe('heartbeat');
    await until(() => received.length === 2);
    expect(received[0]).toMatchObject({ destination: 'marketData.subscribe', cst: 'cst-1', securityToken: 'sec-1', payload: { epics: ['EURUSD'] } });
    expect(received[1]).toMatchObject({ destination: 'OHLCMarketData.subscribe', payload: { resolutions: ['MINUTE'], type: 'classic' } });
    send('quote', { epic: 'GOLD', bid: 1, ofr: 2, timestamp: NOW * 1000 });
    send('quote', { epic: 'EURUSD', bid: 1.2, ofr: 1.3, timestamp: NOW * 1000 });
    expect((await stream.next()).value).toMatchObject({ tick: { bid: 1.2 } });
    send('ohlc.event', { epic: 'EURUSD', resolution: 'HOUR', priceType: 'bid', t: NOW * 1000, o: 1, h: 1, l: 1, c: 1 });
    send('ohlc.event', { epic: 'EURUSD', resolution: 'MINUTE', priceType: 'bid', t: NOW * 1000, o: 1, h: 2, l: 1, c: 2 });
    expect((await stream.next()).value).toMatchObject({ bar: { time: NOW, close: 2 } });
    const closed = new Promise((resolve) => clients[0].once('close', resolve));
    abort.abort();
    expect((await stream.next()).done).toBe(true);
    await closed;
    expect(received.map((m) => m.destination)).toContain('marketData.unsubscribe');
  });

  it('serves the stream to the browser as server-sent events', async () => {
    const abort = new AbortController();
    const response = await streamRoute(new Request('http://local/api/market/stream?symbol=CAPITAL:EURUSD&interval=MINUTE', { signal: abort.signal }));
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const reader = response.body!.getReader();
    const read = async () => new TextDecoder().decode((await reader.read()).value);
    expect(await read()).toContain('event: heartbeat');
    await until(() => received.length === 2);
    send('quote', { epic: 'EURUSD', bid: 1.2, ofr: 1.3, timestamp: NOW * 1000 });
    const event = await read();
    expect(event).toContain('"bid":1.2');
    expect(event).not.toMatch(/cst-1|sec-1|key-123/);
    abort.abort();
    await reader.cancel();
  });

  it('rejects unknown intervals and brokers without a relay', async () => {
    const ask = (query: string) => streamRoute(new Request(`http://local/api/market/stream?${query}`));
    expect((await ask('symbol=CAPITAL:EURUSD&interval=nope')).status).toBe(400);
    expect((await ask('symbol=BINANCE:BTCUSD&interval=1m')).status).toBeGreaterThanOrEqual(400);
  });
});
