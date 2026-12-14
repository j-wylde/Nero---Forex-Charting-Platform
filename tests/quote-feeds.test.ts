import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { WebSocketServer, type WebSocket as Socket } from 'ws';
import {
  biquoteCategory, biquotePrecision, parseOhlc as parseBiquoteOhlc, parseQuote, parseQuotes as parseBiquoteQuotes, parseSymbols, parseTime as biquoteTime,
} from '@/lib/market/biquote/protocol';
import {
  isMetal, parseInstruments, parseOhlc as parseFastOhlc, parsePairs, parseQuotes as parseFastQuotes, parseStreamMessage, parseTime as fastTime,
} from '@/lib/market/fastforex/protocol';
import { biquote } from '@/lib/market/providers/biquote';
import { fastforex } from '@/lib/market/providers/fastforex';
import { getProvider, keyedDataAllowed, providerUsable, unusableReason } from '@/lib/market/providers/registry';
import { resetBiquoteClient } from '@/lib/market/server/biquoteClient';
import { biquoteStream, resetBiquoteStream } from '@/lib/market/server/biquoteStream';
import { clearCatalogue, searchMarkets } from '@/lib/market/server/catalogue';
import { resetFastforexClient } from '@/lib/market/server/fastforexClient';
import { fastforexStream, resetFastforexStream } from '@/lib/market/server/fastforexStream';
import { findSymbol, SYMBOLS } from '@/lib/market/symbols';
import { MarketError } from '@/lib/market/types';

const T0 = 1_749_556_800; // a Tuesday, 12:00:00 UTC
const iso = (sec: number) => new Date(sec * 1000).toISOString();

describe('BiQuote protocol', () => {
  it('reads candles and keeps the tick count as volume, rejecting bad rows', () => {
    const { bars, rejected } = parseBiquoteOhlc({
      symbol: 'EURUSD', interval: '1h',
      bars: [
        { openTime: iso(T0), open: 1.1, high: 1.2, low: 1.0, close: 1.15, volume: 0, tickVolume: 42, isOpen: true },
        { openTime: 'nope', open: 1, high: 1, low: 1, close: 1 },
        { openTime: iso(T0 - 3600), open: 1, high: 1, low: 1, close: 0 },
        null,
        { openTime: T0 - 7200, open: '1.0', high: '1.1', low: '0.9', close: '1.05', volume: 7 },
      ],
    });
    expect(bars).toEqual([
      { time: T0, open: 1.1, high: 1.2, low: 1, close: 1.15, volume: 42 },
      { time: T0 - 7200, open: 1, high: 1.1, low: 0.9, close: 1.05, volume: 7 },
    ]);
    expect(rejected).toBe(3);
    expect(parseBiquoteOhlc('nonsense')).toEqual({ bars: [], rejected: 0 });
  });

  it('reads times given as seconds, milliseconds or dates', () => {
    expect(biquoteTime(T0)).toBe(T0);
    expect(biquoteTime(T0 * 1000)).toBe(T0);
    expect(biquoteTime(String(T0))).toBe(T0);
    expect(biquoteTime(iso(T0))).toBe(T0);
    expect(biquoteTime('x')).toBeNull();
  });

  it('uses the mid price and reads freshness', () => {
    expect(parseQuote({ symbol: 'XAUUSD', bid: 2650.1, ask: 2650.5, mid: 2650.3, timestamp: T0, dayDiffPercent: 0.5, stale: false, marketState: 'Open' }))
      .toEqual({ symbol: 'XAUUSD', price: 2650.3, bid: 2650.1, ask: 2650.5, time: T0, dayPercent: 0.5, stale: false, marketState: 'Open' });
    expect(parseQuote({ symbol: 'A', bid: 1, ask: 3 })?.price).toBe(2);
    expect(parseQuote({ symbol: 'A', mid: 0 })).toBeNull();
    expect(parseQuote({ bid: 1 })).toBeNull();
    expect(parseBiquoteQuotes([{ symbol: 'A', mid: 1 }, { nope: 1 }])).toHaveLength(1);
    expect(parseBiquoteQuotes({ items: [{ symbol: 'B', mid: 2 }] })).toHaveLength(1);
  });

  it('files markets by type and name', () => {
    expect(parseSymbols([{ name: 'EURUSD', description: 'Euro', type: 'Forex' }, { name: '', type: 'x' }, 5])).toHaveLength(1);
    expect(biquoteCategory('Forex', 'XAUUSD')).toBe('metals');
    expect(biquoteCategory('Forex', 'EURUSD')).toBe('forex');
    expect(biquoteCategory('Index', 'US30')).toBe('indices');
    expect(biquoteCategory('Stock', 'AAPL')).toBe('stocks');
    expect(biquoteCategory('Crypto', 'BTCUSD')).toBe('crypto');
    expect(biquoteCategory('Commodity', 'USOIL')).toBe('commodities');
    expect(biquotePrecision('forex', 'USDJPY')).toBe(3);
    expect(biquotePrecision('forex', 'EURUSD')).toBe(5);
  });
});

describe('FastForex protocol', () => {
  it('reads bid-based candles, with string prices and any time format, and no volume', () => {
    const { bars, rejected } = parseFastOhlc({
      results: [
        { dtm: T0 * 1000, o: 1.1, h: 1.2, l: 1, c: 1.15 },
        { dtm: '2026-11-04T00:00:00Z', o: '2', h: '3', l: '1', c: '2.5' },
        { dtm: '2026-11-03', o: 1, h: 1, l: 1, c: 1 },
        { dtm: 'bad', o: 1, h: 1, l: 1, c: 1 },
        { dtm: T0, o: 0, h: 1, l: 1, c: 1 },
      ],
    });
    expect(bars).toEqual([
      { time: T0, open: 1.1, high: 1.2, low: 1, close: 1.15, volume: 0 },
      { time: Date.UTC(2026, 10, 4) / 1000, open: 2, high: 3, low: 1, close: 2.5, volume: 0 },
      { time: Date.UTC(2026, 10, 3) / 1000, open: 1, high: 1, low: 1, close: 1, volume: 0 },
    ]);
    expect(rejected).toBe(2);
    expect(fastTime('2026-11-04 15:30:00')).toBe(Date.UTC(2026, 10, 4, 15, 30) / 1000);
    expect(fastTime('2026-11-04T15:30:00-05:00')).toBe(Date.UTC(2026, 10, 4, 20, 30) / 1000);
  });

  it('reads quotes, pairs and metals lists', () => {
    const quotes = parseFastQuotes({ quotes: { EURUSD: { bid: '1.12422', ask: '1.12424', tsp: String(T0 * 1000), size: 1 }, 'GBP/USD': { bid: '1.3', tsp: '1' }, BAD: { bid: 'x' } } });
    expect(quotes.get('EURUSD')).toEqual({ bid: 1.12422, ask: 1.12424, time: T0 });
    expect(quotes.get('GBPUSD')?.ask).toBeNull();
    expect(quotes.has('BAD')).toBe(false);
    expect(parsePairs({ pairs: { 'EUR/USD': { base: 'EUR', quote: 'USD', alt: 'EURUSD' }, x: { alt: 'bad!' } } }))
      .toEqual([{ code: 'EURUSD', name: 'Euro / US Dollar', category: 'forex' }]);
    expect(parseInstruments({ instruments: { XAUUSD: { name: 'Gold', type: 'spot' }, XAUAUD: { name: 'Gold' }, XAGXAU: { type: 'ratio' }, XCUUSD: { name: 'Copper', type: 'spot' } } }).map((m) => m.code))
      .toEqual(['XAUUSD', 'XCUUSD']);
    expect(isMetal('XAUUSD')).toBe(true);
    expect(isMetal('EURUSD')).toBe(false);
  });

  it('reads stream frames: bid is the tick price, errors carry their status', () => {
    expect(parseStreamMessage('{"op":"auth","status":200}')).toEqual({ kind: 'authed' });
    expect(parseStreamMessage('{"op":"connect"}')).toEqual({ kind: 'connect' });
    expect(parseStreamMessage('{"op":"price","sym":"EURUSD","bid":"1.1","ask":"1.2","tsp":' + T0 * 1000 + '}'))
      .toEqual({ kind: 'tick', symbol: 'EURUSD', tick: { time: T0, price: 1.1, bid: 1.1, ask: 1.2 } });
    expect(parseStreamMessage('{"op":"price","sym":"EURUSD","bid":"x"}')).toBeNull();
    expect(parseStreamMessage('{"status":403,"message":"No access to requested stream."}')).toEqual({ kind: 'error', status: 403, message: 'No access to requested stream.' });
    expect(parseStreamMessage('{"op":"auth","status":401}')).toMatchObject({ kind: 'error', status: 401 });
    expect(parseStreamMessage('junk')).toBeNull();
  });
});

describe('catalogue', () => {
  it('lists the two feeds’ markets as their own broker’s symbols', () => {
    expect(findSymbol('BIQUOTE:EURUSD')).toMatchObject({ source: 'biquote', code: 'EURUSD' });
    expect(findSymbol('FASTFOREX:XAUUSD')).toMatchObject({ source: 'fastforex', code: 'XAUUSD', category: 'metals' });
    // Not a built-in market: it is held as pending until the broker's own list supplies the details.
    expect(SYMBOLS.some((m) => m.id === 'FASTFOREX:USOIL')).toBe(false);
    expect(SYMBOLS.filter((s) => s.source === 'fastforex').every((s) => s.category === 'forex' || s.category === 'metals')).toBe(true);
    expect(findSymbol('BIQUOTE:EURUSD')!.note).toContain('MetaTrader');
    expect(findSymbol('FASTFOREX:EURUSD')!.note).toContain('bid');
  });
});

describe('providers against stand-in servers', () => {
  let server: http.Server;
  let sockets: WebSocketServer;
  let live: Socket | null = null;
  const frames: string[] = [];
  const seen: { url: string; key: string | undefined }[] = [];
  let reply: (url: URL) => { status?: number; body: unknown } = () => ({ body: {} });

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      seen.push({ url: req.url ?? '', key: req.headers['x-api-key'] as string | undefined });
      const { status = 200, body } = reply(new URL(req.url ?? '', 'http://x'));
      res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    sockets = new WebSocketServer({ port: 0, host: '127.0.0.1' });
    sockets.on('connection', (ws) => {
      live = ws;
      ws.on('message', (data) => {
        frames.push(String(data));
        if (String(data).includes('"auth"')) ws.send('{"op":"auth","status":200}');
      });
    });
    await new Promise<void>((resolve) => sockets.on('listening', () => resolve()));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    process.env.BIQUOTE_API_URL = base;
    process.env.FASTFOREX_API_URL = base;
    process.env.FASTFOREX_WS_URL = `ws://127.0.0.1:${(sockets.address() as AddressInfo).port}`;
    process.env.FASTFOREX_API_KEY = 'ff_test_key';
  });
  afterAll(async () => {
    resetFastforexStream();
    resetBiquoteStream();
    sockets.close();
    await new Promise((resolve) => server.close(resolve));
    for (const name of ['BIQUOTE_API_URL', 'FASTFOREX_API_URL', 'FASTFOREX_WS_URL', 'FASTFOREX_API_KEY', 'DISABLE_BIQUOTE', 'DISABLE_FASTFOREX']) delete process.env[name];
  });
  afterEach(() => {
    seen.length = 0;
    frames.length = 0;
    resetBiquoteClient();
    resetFastforexClient();
    resetBiquoteStream();
    resetFastforexStream();
    clearCatalogue();
  });

  it('BiQuote needs no key and can be switched off', () => {
    expect(getProvider('biquote')).toBe(biquote);
    expect(biquote.requiresKey).toBe(false);
    expect(providerUsable(biquote)).toBe(true);
    process.env.DISABLE_BIQUOTE = 'true';
    expect(biquote.isConfigured()).toBe(false);
    expect(unusableReason(biquote)).toContain('switched off');
    delete process.env.DISABLE_BIQUOTE;
  });

  it('BiQuote reads candles, pages back with `to`, and reports a market it has no prices for', async () => {
    reply = (url) => {
      if (url.pathname === '/api/NOPE/ohlc') return { status: 404, body: {} };
      const to = url.searchParams.get('to');
      const top = to ? Date.parse(to) / 1000 : T0;
      return { body: { bars: [top, top - 3600, top - 7200].map((t) => ({ openTime: iso(t), open: 1, high: 2, low: 0.5, close: 1.5, tickVolume: 9 })) } };
    };
    const first = await biquote.fetchBars({ symbol: 'EURUSD', interval: '1h', limit: 3 });
    expect(first.bars).toHaveLength(3);
    expect(seen[0].url).toContain('interval=1h');
    const older = await biquote.fetchBars({ symbol: 'EURUSD', interval: '1h', limit: 3, before: T0 - 7200 });
    expect(seen[1].url).toContain(`to=${encodeURIComponent(iso(T0 - 7201))}`);
    expect(older.bars.every((b) => b.time < T0 - 7200)).toBe(true);
    await expect(biquote.fetchBars({ symbol: 'NOPE', interval: '1h', limit: 3 })).rejects.toMatchObject({ code: 'unsupported' });
    await expect(biquote.fetchBars({ symbol: 'EURUSD', interval: '2h', limit: 3 })).rejects.toMatchObject({ code: 'unsupported' });
  });

  it('BiQuote sends repeated symbol parameters and derives the day’s change', async () => {
    reply = () => ({ body: [
      { symbol: 'EURUSD', bid: 1.099, ask: 1.101, mid: 1.1, timestamp: T0, dayDiffPercent: 10, stale: false },
    ] });
    const quotes = await biquote.fetchQuotes([{ id: 'BIQUOTE:EURUSD', code: 'EURUSD' }, { id: 'BIQUOTE:GBPUSD', code: 'GBPUSD' }]);
    expect(seen[0].url).toBe('/api/latest?symbols=EURUSD&symbols=GBPUSD');
    expect(quotes[0]).toMatchObject({ price: 1.1, bid: 1.099, ask: 1.101, changePercent: 10, source: 'biquote' });
    expect(quotes[0].change).toBeCloseTo(0.1, 9);
    expect(quotes[1]).toMatchObject({ price: null, error: 'Not offered by BiQuote' });
    reply = () => ({ status: 429, body: {} });
    expect((await biquote.fetchQuotes([{ id: 'BIQUOTE:EURUSD', code: 'EURUSD' }]))[0].error).toContain('rate limit');
  });

  it('BiQuote streams a price only when it changes, and never sends a stale one', async () => {
    let n = 0;
    reply = () => {
      n += 1;
      return { body: [{ symbol: 'EURUSD', bid: 1.1, ask: 1.2, mid: 1.15, timestamp: n < 3 ? T0 : T0 + 1, stale: n >= 5 }] };
    };
    const abort = new AbortController();
    const stream = biquoteStream('EURUSD', abort.signal);
    const events: unknown[] = [];
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline && events.filter((e) => e !== 'heartbeat').length < 2) events.push((await stream.next()).value);
    const ticks = events.filter((e) => e !== 'heartbeat');
    expect(ticks).toEqual([{ tick: { time: T0, price: 1.15, bid: 1.1, ask: 1.2 } }, { tick: { time: T0 + 1, price: 1.15, bid: 1.1, ask: 1.2 } }]);
    abort.abort();
    expect((await stream.next()).done).toBe(true);
  });

  it('BiQuote lists live markets and its built-in ones drop out when it lacks them', async () => {
    reply = () => ({ body: [
      { name: 'EURUSD', description: 'Euro vs US Dollar', type: 'Forex' },
      { name: 'US30', description: 'Dow Jones', type: 'Index' },
    ] });
    const { markets } = await searchMarkets({ query: '', category: 'all', source: 'biquote', limit: 50 });
    expect(markets.map((m) => m.id)).toEqual(['BIQUOTE:EURUSD', 'BIQUOTE:US30']);
    expect(markets[1]).toMatchObject({ category: 'indices', code: 'US30' });
    expect(seen[0].url).toContain('liveOnly=true');
  });

  it('FastForex is configured only with a key, and gated like other keyed brokers', () => {
    expect(getProvider('fastforex')).toBe(fastforex);
    expect(providerUsable(fastforex)).toBe(keyedDataAllowed());
    const key = process.env.FASTFOREX_API_KEY;
    process.env.FASTFOREX_API_KEY = '';
    expect(fastforex.isConfigured()).toBe(false);
    expect(unusableReason(fastforex)).toContain('FASTFOREX_API_KEY');
    process.env.FASTFOREX_API_KEY = key;
  });

  it('FastForex sends the key as a header, never in the address, and reads candles by instrument or pair', async () => {
    reply = () => ({ body: { results: [{ dtm: T0 * 1000, o: 1, h: 2, l: 0.5, c: 1.5 }] } });
    const fx = await fastforex.fetchBars({ symbol: 'EURUSD', interval: 'PT1H', limit: 500 });
    expect(seen[0].key).toBe('ff_test_key');
    expect(seen[0].url).not.toContain('ff_test');
    expect(seen[0].url).toContain('/fx/ohlc/time-series?pair=EURUSD&interval=PT1H&limit=100');
    expect(fx.bars).toEqual([{ time: T0, open: 1, high: 2, low: 0.5, close: 1.5, volume: 0 }]);
    await fastforex.fetchBars({ symbol: 'XAUUSD', interval: 'PT1M', limit: 10, before: T0 + 1 });
    expect(seen[1].url).toContain('/metals/ohlc/time-series?instrument=XAUUSD');
    expect(seen[1].url).toContain(`end=${T0 * 1000}`);
    await expect(fastforex.fetchBars({ symbol: 'EURUSD', interval: 'PT5M', limit: 5 })).rejects.toMatchObject({ code: 'unsupported' });
  });

  it('FastForex steps back over an empty window and drops bars at or after `before`', async () => {
    let calls = 0;
    reply = () => {
      calls += 1;
      return { body: { results: calls === 1 ? [] : [{ dtm: (T0 - 60) * 1000, o: 1, h: 1, l: 1, c: 1 }, { dtm: T0 * 1000, o: 1, h: 1, l: 1, c: 1 }] } };
    };
    const { bars } = await fastforex.fetchBars({ symbol: 'EURUSD', interval: 'PT1M', limit: 5, before: T0 });
    expect(calls).toBe(2);
    expect(bars.map((b) => b.time)).toEqual([T0 - 60]);
    reply = () => ({ body: { results: [] } });
    expect((await fastforex.fetchBars({ symbol: 'EURUSD', interval: 'P1D', limit: 5 })).hasMore).toBe(false);
  });

  it('FastForex says when the plan does not include an endpoint', async () => {
    reply = () => ({ status: 403, body: {} });
    await expect(fastforex.fetchBars({ symbol: 'EURUSD', interval: 'PT1H', limit: 5 })).rejects.toThrow(/plan/);
    const quotes = await fastforex.fetchQuotes([{ id: 'FASTFOREX:EURUSD', code: 'EURUSD' }]);
    expect(quotes[0].price).toBeNull();
    expect(quotes[0].error).toMatch(/plan/);
  });

  it('FastForex quotes pairs and metals separately, in batches, from the bid', async () => {
    reply = (url) => ({
      body: url.pathname === '/fx/quote'
        ? { quotes: { EURUSD: { bid: '1.1', ask: '1.2', tsp: '1' } } }
        : { quotes: { XAUUSD: { bid: '2650.1', ask: '2650.4', tsp: '1' } } },
    });
    const quotes = await fastforex.fetchQuotes([
      { id: 'FASTFOREX:EURUSD', code: 'EURUSD' }, { id: 'FASTFOREX:XAUUSD', code: 'XAUUSD' }, { id: 'FASTFOREX:GBPUSD', code: 'GBPUSD' },
    ]);
    expect(seen.map((s) => s.url)).toEqual(['/fx/quote?pairs=EURUSD%2CGBPUSD', '/metals/quote?instruments=XAUUSD']);
    expect(quotes[0]).toMatchObject({ price: 1.1, bid: 1.1, ask: 1.2, change: null, source: 'fastforex' });
    expect(quotes[1]).toMatchObject({ price: 2650.1, ask: 2650.4 });
    expect(quotes[2]).toMatchObject({ price: null, error: 'Not offered by FastForex' });
  });

  it('FastForex lists every pair its plan quotes, and metals when allowed', async () => {
    reply = (url) => url.pathname === '/fx/pairs'
      ? { body: { pairs: { 'EUR/USD': { base: 'EUR', quote: 'USD', alt: 'EURUSD' }, 'USD/NGN': { base: 'USD', quote: 'NGN', alt: 'USDNGN' } } } }
      : { status: 403, body: {} };
    const { markets, sources } = await searchMarkets({ query: '', category: 'all', source: 'fastforex', limit: 50 });
    expect(markets.map((m) => m.id)).toEqual(['FASTFOREX:EURUSD', 'FASTFOREX:USDNGN']);
    expect(markets[1]).toMatchObject({ name: 'US Dollar / Nigerian Naira', category: 'forex' });
    expect(sources[0].usable).toBe(true);
  });

  it('FastForex streams bid and ask over one shared, authenticated connection', async () => {
    const abort = new AbortController();
    const stream = fastforexStream('EURUSD', abort.signal);
    expect((await stream.next()).value).toBe('heartbeat');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(JSON.parse(frames[0])).toEqual({ op: 'auth', key: 'ff_test_key' });
    expect(JSON.parse(frames[1])).toEqual({ op: 'subscribe', stream: 'fx1s', pairs: ['EURUSD'] });
    live!.send(JSON.stringify({ op: 'price', sym: 'EURUSD', bid: '1.1', ask: '1.2', tsp: T0 * 1000 }));
    live!.send(JSON.stringify({ op: 'price', sym: 'GBPUSD', bid: '9', ask: '9' }));
    expect((await stream.next()).value).toEqual({ tick: { time: T0, price: 1.1, bid: 1.1, ask: 1.2 } });
    abort.abort();
    expect((await stream.next()).done).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(frames.some((f) => f.includes('"unsubscribe"'))).toBe(true);
  });

  it('FastForex streams metals on their own stream and reports a plan without it', async () => {
    const abort = new AbortController();
    const stream = fastforexStream('XAUUSD', abort.signal);
    await stream.next();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(JSON.parse(frames[1])).toEqual({ op: 'subscribe', stream: 'metals1s', pairs: ['XAUUSD'] });
    live!.send('{"status":403,"message":"No access to requested stream."}');
    await expect(stream.next()).rejects.toMatchObject({ code: 'forbidden', message: expect.stringContaining('No access') });
    abort.abort();
  });

  it('FastForex refuses more streams than the plan allows', async () => {
    process.env.FASTFOREX_STREAM_SYMBOLS = '1';
    const a = new AbortController();
    const first = fastforexStream('EURUSD', a.signal);
    await first.next();
    await expect(fastforexStream('GBPUSD', new AbortController().signal).next()).rejects.toBeInstanceOf(MarketError);
    a.abort();
    delete process.env.FASTFOREX_STREAM_SYMBOLS;
  });
});
