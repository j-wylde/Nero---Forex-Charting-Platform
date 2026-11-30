import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChartFeed, type FeedDeps, type FeedInfo } from '@/lib/feed/ChartFeed';
import { binanceTransport, parseBinanceMessage, type LiveHandlers, type SocketLike } from '@/lib/feed/transports';
import { MarketError, type Candle, type CandleResponse } from '@/lib/market/types';

const HOUR = 3600;
const START = Date.parse('2026-01-14T00:00:00Z') / 1000;
const bar = (i: number, close = 10): Candle => ({ time: START + i * HOUR, open: 10, high: Math.max(10, close), low: Math.min(10, close), close, volume: 1 });
const response = (candles: Candle[], extra: Partial<CandleResponse> = {}): CandleResponse => ({
  candles, source: 'binance', sourceSymbol: 'BTCUSDT', hasMore: true, aggregatedFrom: null, forming: [],
  nativeInterval: '1h', live: { kind: 'binance-ws' }, rejected: 0, ...extra,
});

function harness(fetcher: FeedDeps['fetchCandles'], symbol = 'BTCUSD') {
  const connections: LiveHandlers[] = [];
  let closed = 0;
  let info: FeedInfo = { status: 'connecting' };
  let series: Candle[] = [];
  const quotes: Array<[number | null, number | null]> = [];
  const fetch = vi.fn(fetcher);
  const feed = new ChartFeed(
    symbol, '1h',
    {
      onReset: (c) => (series = c),
      onMerge: (c) => (series = c),
      onUpdate: (_c, all) => (series = all),
      onQuote: (b, a) => quotes.push([b, a]),
      onInfo: (i) => (info = i),
    },
    {
      fetchCandles: fetch,
      transport: () => (handlers) => {
        connections.push(handlers);
        return () => { closed += 1; };
      },
      now: () => Date.now(),
    },
  );
  return { feed, fetch, connections, quotes, get info() { return info; }, get series() { return series; }, get closed() { return closed; } };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime((START + 5 * HOUR + 60) * 1000);
});
afterEach(() => vi.useRealTimers());

describe('ChartFeed', () => {
  const history = () => Promise.resolve(response([bar(3), bar(4), bar(5)]));

  it('loads history, goes live and applies updates in order', async () => {
    const h = harness(history);
    await h.feed.start();
    h.connections[0].onOpen();
    expect(h.info).toMatchObject({ status: 'live', source: 'binance', sourceSymbol: 'BTCUSDT' });
    h.connections[0].onBar(bar(5, 12));
    h.connections[0].onBar(bar(6, 13));
    h.connections[0].onBar(bar(4, 99));
    expect(h.series.map((c) => c.close)).toEqual([10, 10, 12, 13]);
    h.feed.dispose();
    expect(h.closed).toBeGreaterThan(0);
  });

  it('prepends older pages without duplicates', async () => {
    const h = harness((q) => Promise.resolve(q.before ? response([bar(1), bar(2), bar(3, 99)], { hasMore: false }) : response([bar(3), bar(4)])));
    await h.feed.start();
    await Promise.all([h.feed.loadOlder(), h.feed.loadOlder()]);
    expect(h.fetch).toHaveBeenCalledTimes(2);
    expect(h.fetch.mock.calls[1][0]).toMatchObject({ before: bar(3).time, symbol: 'BTCUSD' });
    expect(h.series.map((c) => c.time)).toEqual([1, 2, 3, 4].map((i) => bar(i).time));
    expect(h.series[2].close).toBe(10);
    expect(h.info.hasMore).toBe(false);
  });

  it('waits out a failed history page before retrying', async () => {
    const h = harness((q) => (q.before ? Promise.reject(new MarketError('rate_limited', 'slow', 10)) : history()));
    await h.feed.start();
    await h.feed.loadOlder();
    await h.feed.loadOlder();
    expect(h.fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(10_000);
    await h.feed.loadOlder();
    expect(h.fetch.mock.calls.filter((c) => c[0].before)).toHaveLength(2);
    h.feed.dispose();
  });

  it('reconnects after a drop and fills the gap from history', async () => {
    let calls = 0;
    const h = harness(() => Promise.resolve(response(++calls === 1 ? [bar(3), bar(4)] : [bar(4, 11), bar(5, 12)])));
    await h.feed.start();
    h.connections[0].onOpen();
    h.connections[0].onDrop();
    expect(h.info.status).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(2000);
    expect(h.connections).toHaveLength(2);
    h.connections[1].onOpen();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.series.map((c) => c.close)).toEqual([10, 11, 12]);
    expect(h.info.status).toBe('live');
    h.feed.dispose();
  });

  it('replaces the series when an outage outlasts one page', async () => {
    let calls = 0;
    const h = harness(() => Promise.resolve(response(++calls === 1 ? [bar(1), bar(2)] : [bar(900), bar(901)])));
    await h.feed.start();
    h.connections[0].onOpen();
    await vi.advanceTimersByTimeAsync(0);
    h.connections[0].onDrop();
    await vi.advanceTimersByTimeAsync(2000);
    h.connections[1].onOpen();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.series.map((c) => c.time)).toEqual([bar(900).time, bar(901).time]);
    h.feed.dispose();
  });

  it('treats a silent socket as dead while the market is open', async () => {
    const h = harness(history);
    await h.feed.start();
    h.connections[0].onOpen();
    await vi.advanceTimersByTimeAsync(40_000);
    expect(h.connections.length).toBeGreaterThan(1);
    h.feed.dispose();
  });

  it('does not reconnect a quiet forex feed at the weekend, and says closed', async () => {
    vi.setSystemTime(Date.parse('2026-01-17T12:00:00Z'));
    const h = harness(() => Promise.resolve(response([bar(1)], { source: 'capital', live: { kind: 'sse' } })), 'CAPITAL:EURUSD');
    await h.feed.start();
    h.connections[0].onOpen();
    await vi.advanceTimersByTimeAsync(45_000);
    expect(h.connections).toHaveLength(1);
    expect(h.info.status).toBe('closed');
    h.feed.dispose();
  });

  it('builds bars from ticks and passes bid and ask through', async () => {
    const h = harness(() => Promise.resolve(response([bar(5)], { source: 'capital', live: { kind: 'sse' } })), 'CAPITAL:EURUSD');
    await h.feed.start();
    h.connections[0].onTick({ time: START + 6 * HOUR + 1, price: 15, bid: 14.9, ask: 15.1 });
    expect(h.series.at(-1)).toMatchObject({ time: bar(6).time, open: 15, close: 15 });
    expect(h.quotes.at(-1)).toEqual([14.9, 15.1]);
    h.feed.dispose();
  });

  it('falls back to polling when the stream never connects', async () => {
    const h = harness(() => Promise.resolve(response([bar(5)], { source: 'capital', live: { kind: 'sse' } })), 'CAPITAL:EURUSD');
    await h.feed.start();
    for (let i = 0; i < 6 && h.info.status !== 'polling'; i += 1) {
      h.connections.at(-1)!.onDrop();
      await vi.advanceTimersByTimeAsync(10_000);
    }
    expect(h.info).toMatchObject({ status: 'polling', pollSeconds: 15 });
    h.feed.dispose();
  });

  it('polls when the provider has no stream and flags failures honestly', async () => {
    let fail = false;
    const h = harness(() => (fail ? Promise.reject(new Error('x')) : Promise.resolve(response([bar(5)], { source: 'capital', live: { kind: 'poll', seconds: 60 } }))), 'CAPITAL:AAPL');
    await h.feed.start();
    expect(h.info.pollSeconds).toBe(60);
    fail = true;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(h.info.status).toBe('historical');
    h.feed.dispose();
  });

  it('shows unavailable and does not retry configuration errors', async () => {
    const h = harness(() => Promise.reject(new MarketError('not_configured', 'Add a key')));
    await h.feed.start();
    expect(h.info).toMatchObject({ status: 'unavailable', message: 'Add a key' });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(h.fetch).toHaveBeenCalledTimes(1);
  });

  it('stays silent after disposal', async () => {
    let release!: (r: CandleResponse) => void;
    const h = harness(() => new Promise((resolve) => (release = resolve)));
    const started = h.feed.start();
    h.feed.dispose();
    release(response([bar(1)]));
    await started;
    expect(h.series).toEqual([]);
    expect(h.connections).toHaveLength(0);
  });
});

describe('Binance transport', () => {
  it('parses kline and book messages', () => {
    expect(parseBinanceMessage(JSON.stringify({ data: { e: 'kline', k: { t: 3_600_000, o: '1', h: '2', l: '0.5', c: '1.5', v: '9' } } })))
      .toEqual({ bar: { time: 3600, open: 1, high: 2, low: 0.5, close: 1.5, volume: 9 } });
    expect(parseBinanceMessage(JSON.stringify({ data: { u: 1, s: 'BTCUSDT', b: '1', B: '2', a: '3', A: '4' } }))).toEqual({ book: { bid: 1, ask: 3 } });
    expect(parseBinanceMessage('nope')).toBeNull();
  });
  it('subscribes to both streams and reports one drop', () => {
    let url = '';
    const socket: SocketLike = { close: vi.fn(), onopen: null, onmessage: null, onclose: null, onerror: null };
    const handlers = { onOpen: vi.fn(), onBar: vi.fn(), onTick: vi.fn(), onAlive: vi.fn(), onDrop: vi.fn() };
    binanceTransport('BTCUSDT', '15m', (u) => { url = u; return socket; })(handlers);
    expect(url).toContain('/stream?streams=btcusdt@kline_15m/btcusdt@bookTicker');
    socket.onerror!(new Event('error'));
    socket.onclose!({} as CloseEvent);
    expect(handlers.onDrop).toHaveBeenCalledTimes(1);
  });
});
