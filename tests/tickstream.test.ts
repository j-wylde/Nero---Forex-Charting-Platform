import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeAll, afterAll, describe, expect, it } from 'vitest';
import { WebSocketServer } from 'ws';
import { tickstream } from '@/lib/market/providers/tickstream';
import { getProvider, providerUsable } from '@/lib/market/providers/registry';
import { resetTickstreamStream } from '@/lib/market/server/tickstreamStream';
import { getCandles } from '@/lib/market/server/service';
import { barsFromTrades, FUTURES, parseQuote, parseStreamMessage, parseTrades } from '@/lib/market/tickstream/protocol';
import { findSymbol, SYMBOLS } from '@/lib/market/symbols';
import { requireTimeframe } from '@/lib/market/timeframes';
import { MarketError } from '@/lib/market/types';

const T0 = 1_749_556_800; // a Tuesday, 12:00:00 UTC
const row = (sec: number, price: number, size = 1) => ({ ts: (T0 + sec) * 1_000_000, price, size, side: 'buy' });

describe('tick-stream protocol', () => {
  it('reads trades, drops malformed rows and sorts oldest first', () => {
    const { trades, truncated, rejected } = parseTrades({
      truncated: true,
      ticks: [row(90, 5, 2), row(10, 4), { ts: 'x', price: 1 }, { ts: 1, price: -1 }, null, row(30, 6, -3)],
    });
    expect(truncated).toBe(true);
    expect(rejected).toBe(3);
    expect(trades.map((t) => [t.ts - T0, t.price, t.size])).toEqual([[10, 4, 1], [30, 6, 0], [90, 5, 2]]);
    expect(parseTrades('nonsense')).toEqual({ trades: [], truncated: false, rejected: 0 });
  });

  it('builds one-minute bars from trades without inventing empty minutes', () => {
    const { trades } = parseTrades({ ticks: [row(1, 10, 1), row(20, 12, 2), row(50, 9, 3), row(61, 11, 1), row(400, 20, 5)] });
    const bars = barsFromTrades(trades);
    expect(bars).toEqual([
      { time: T0, open: 10, high: 12, low: 9, close: 9, volume: 6 },
      { time: T0 + 60, open: 11, high: 11, low: 11, close: 11, volume: 1 },
      { time: T0 + 360, open: 20, high: 20, low: 20, close: 20, volume: 5 },
    ]);
  });

  it('reads quotes and stream frames', () => {
    expect(parseQuote({ price: 5283.25, bid: 5283, ask: 5283.25 })).toEqual({ price: 5283.25, bid: 5283, ask: 5283.25 });
    expect(parseQuote({ price: 'x' })).toEqual({ price: null, bid: null, ask: null });
    expect(parseStreamMessage(JSON.stringify({ type: 'tick', symbol: 'ES', price: 5283.25, size: 3, ts: T0, tsu: T0 * 1e6 + 412000 })))
      .toEqual({ kind: 'tick', symbol: 'ES', tick: { time: T0, price: 5283.25, bid: null, ask: null } });
    expect(parseStreamMessage('{"type":"tick","symbol":"ES","price":0,"ts":1}')).toBeNull();
    expect(parseStreamMessage('{"type":"ping"}')).toEqual({ kind: 'ping' });
    expect(parseStreamMessage('{"type":"welcome","plan":"free"}')).toEqual({ kind: 'welcome' });
    expect(parseStreamMessage('{"type":"error","error":{"code":"plan_required","message":"no"}}'))
      .toEqual({ kind: 'error', code: 'plan_required', message: 'no' });
    expect(parseStreamMessage('not json')).toBeNull();
  });

  it('adds the futures to the catalogue as Tick-stream markets', () => {
    const listed = SYMBOLS.filter((s) => s.source === 'tickstream');
    expect(listed).toHaveLength(FUTURES.length);
    expect(findSymbol('TICKSTREAM:ES')).toMatchObject({ code: 'ES', source: 'tickstream', name: 'E-mini S&P 500 futures' });
    expect(findSymbol('TICKSTREAM:ESZ6')).toBeUndefined();
    expect(new Set(listed.map((s) => s.id)).size).toBe(listed.length);
  });
});

describe('tick-stream provider', () => {
  let server: http.Server;
  let sockets: WebSocketServer;
  const seen: { url: string; auth: string | undefined }[] = [];
  let reply: (url: URL) => { status?: number; body: unknown } = () => ({ body: {} });
  const frames: string[] = [];
  let live: import('ws').WebSocket | null = null;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      seen.push({ url: req.url ?? '', auth: req.headers.authorization });
      const { status = 200, body } = reply(new URL(req.url ?? '', 'http://x'));
      res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    sockets = new WebSocketServer({ port: 0, host: '127.0.0.1' });
    sockets.on('connection', (ws, req) => {
      live = ws;
      frames.push(`open ${req.url}`);
      ws.on('message', (data) => frames.push(String(data)));
    });
    await new Promise<void>((resolve) => sockets.on('listening', () => resolve()));
    process.env.TICKSTREAM_API_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
    process.env.TICKSTREAM_STREAM_URL = `ws://127.0.0.1:${(sockets.address() as AddressInfo).port}/v1/stream`;
    process.env.TICKSTREAM_API_KEY = 'sk_live_test';
  });
  afterAll(async () => {
    resetTickstreamStream();
    sockets.close();
    await new Promise((resolve) => server.close(resolve));
    for (const name of ['API_URL', 'STREAM_URL', 'API_KEY', 'PLAN']) delete process.env[`TICKSTREAM_${name}`];
  });
  afterEach(() => {
    seen.length = 0;
    frames.length = 0;
    delete process.env.TICKSTREAM_PLAN;
  });

  it('is configured only with a key, and gated like other keyed brokers', () => {
    expect(tickstream.isConfigured()).toBe(true);
    expect(getProvider('tickstream')).toBe(tickstream);
    expect(providerUsable(tickstream)).toBe(true);
    const key = process.env.TICKSTREAM_API_KEY;
    process.env.TICKSTREAM_API_KEY = '';
    expect(tickstream.isConfigured()).toBe(false);
    process.env.TICKSTREAM_API_KEY = key;
  });

  it('sends the key as a bearer token, never in the address', async () => {
    reply = () => ({ body: { ticks: [row(1, 100)], truncated: false } });
    const now = Math.floor(Date.now() / 1000);
    reply = () => ({ body: { ticks: [{ ts: (now - 30) * 1e6, price: 100, size: 1 }], truncated: false } });
    await tickstream.fetchBars({ symbol: 'ES', interval: '1m', limit: 100 });
    expect(seen[0].auth).toBe('Bearer sk_live_test');
    expect(seen[0].url).not.toContain('sk_live');
    expect(seen[0].url).toContain('symbol=ES');
  });

  it('builds bars from trades, drops the cut-off oldest minute and steps over a closed market', async () => {
    const now = Math.floor(Date.now() / 1000);
    const minute = Math.floor(now / 60) * 60;
    let calls = 0;
    reply = () => {
      calls += 1;
      if (calls === 1) return { body: { ticks: [], truncated: false } }; // a window with no trades
      return {
        body: {
          truncated: true,
          ticks: [
            { ts: (minute - 60 + 5) * 1e6, price: 11, size: 1 },
            { ts: (minute - 120 + 5) * 1e6, price: 10, size: 1 }, // oldest minute: incomplete
            { ts: (minute - 60 + 40) * 1e6, price: 12, size: 4 },
          ],
        },
      };
    };
    const { bars, hasMore } = await tickstream.fetchBars({ symbol: 'ES', interval: '1m', limit: 100 });
    expect(calls).toBe(2);
    expect(bars).toEqual([{ time: minute - 60, open: 11, high: 12, low: 11, close: 12, volume: 5 }]);
    expect(hasMore).toBe(true);
    expect((await tickstream.fetchBars({ symbol: 'ES', interval: '5m', limit: 10 }).catch((e) => e)) instanceof MarketError).toBe(true);
  });

  it('stops paging at the end of the plan’s history', async () => {
    reply = () => ({ body: { ticks: [], truncated: false } });
    const { bars, hasMore } = await tickstream.fetchBars({ symbol: 'ES', interval: '1m', limit: 100, before: Math.floor(Date.now() / 1000) - 7 * 86_400 - 10 });
    expect(bars).toEqual([]);
    expect(hasMore).toBe(false);
    expect(seen).toHaveLength(0);
  });

  it('builds longer timeframes from the minute bars and says when prices are delayed', async () => {
    const now = Math.floor(Date.now() / 1000);
    const hour = Math.floor(now / 3600) * 3600;
    reply = () => ({
      body: { truncated: false, ticks: [-3600, -3000, -1800, -60].map((back, i) => ({ ts: (hour + back + 1) * 1e6, price: 100 + i, size: 1 })) },
    });
    const free = await getCandles({ symbol: 'TICKSTREAM:ES', timeframe: requireTimeframe('15m'), limit: 20 });
    expect(free.source).toBe('tickstream');
    expect(free.aggregatedFrom).toBe('1m');
    expect(free.delaySeconds).toBe(900);
    expect(free.candles.every((c) => c.time % 900 === 0)).toBe(true);
    process.env.TICKSTREAM_PLAN = 'realtime';
    const { clearMarketCaches } = await import('@/lib/market/server/service');
    clearMarketCaches();
    const paid = await getCandles({ symbol: 'TICKSTREAM:ES', timeframe: requireTimeframe('15m'), limit: 20 });
    expect(paid.delaySeconds).toBeUndefined();
    // Daily bars would need more history than the trades give: refused, not faked.
    await expect(getCandles({ symbol: 'TICKSTREAM:ES', timeframe: requireTimeframe('1D'), limit: 20 })).rejects.toMatchObject({ code: 'unsupported' });
  });

  it('quotes each market and reports one that fails without blanking the rest', async () => {
    reply = (url) => (url.searchParams.get('symbol') === 'NQ' ? { status: 403, body: {} } : { body: { price: 5283.25, bid: 5283, ask: 5283.25 } });
    const quotes = await tickstream.fetchQuotes([{ id: 'TICKSTREAM:ES', code: 'ES' }, { id: 'TICKSTREAM:NQ', code: 'NQ' }]);
    expect(quotes[0]).toMatchObject({ price: 5283.25, bid: 5283, ask: 5283.25, source: 'tickstream' });
    expect(quotes[1].price).toBeNull();
    expect(quotes[1].error).toMatch(/rejected/);
  });

  it('relays live trades over one shared connection and unsubscribes when the reader leaves', async () => {
    const abort = new AbortController();
    const events = tickstream.stream!('ES', '1m', abort.signal);
    expect((await events.next()).value).toBe('heartbeat');
    await vi_waitFor(() => frames.some((f) => f.includes('"subscribe"')));
    expect(frames[0]).toContain('key=sk_live_test');
    expect(JSON.parse(frames[1])).toEqual({ op: 'subscribe', channel: 'ticks', symbols: ['ES'] });
    live!.send(JSON.stringify({ type: 'tick', symbol: 'NQ', price: 1, size: 1, ts: T0 })); // another market: ignored
    live!.send(JSON.stringify({ type: 'tick', symbol: 'ES', price: 5283.25, size: 3, ts: T0, tsu: T0 * 1e6 }));
    const next = await events.next();
    expect(next.value).toEqual({ tick: { time: T0, price: 5283.25, bid: null, ask: null } });
    live!.send(JSON.stringify({ type: 'ping' }));
    expect((await events.next()).value).toBe('heartbeat');
    await vi_waitFor(() => frames.includes('{"op":"pong"}'));
    abort.abort();
    await events.next().catch(() => undefined);
    await vi_waitFor(() => frames.some((f) => f.includes('"unsubscribe"')));
  });

  it('turns a plan error from the stream into a clear failure', async () => {
    const abort = new AbortController();
    const events = tickstream.stream!('GC', '1m', abort.signal);
    await events.next();
    await vi_waitFor(() => frames.some((f) => f.includes('"GC"')));
    live!.send(JSON.stringify({ type: 'error', error: { code: 'plan_required', message: 'upgrade' } }));
    await expect(events.next()).rejects.toThrow(/does not include/);
    abort.abort();
  });
});

async function vi_waitFor(check: () => boolean, ms = 3000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out waiting');
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
}
