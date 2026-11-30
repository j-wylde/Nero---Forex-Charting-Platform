/**
 * Deriv is tested against a local websocket server that follows the documented
 * message formats. This does not prove the live service behaves the same way;
 * `npm run check:providers` does that.
 */
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocketServer, type WebSocket as ServerSocket } from 'ws';
import { ChartFeed, type FeedInfo } from '@/lib/feed/ChartFeed';
import { derivTransport, type LiveHandlers, type SocketLike } from '@/lib/feed/transports';
import { candleRequest, parseDerivCandles, parseDerivOhlc, parseDerivTick } from '@/lib/market/deriv/protocol';
import { deriv, resetDeriv } from '@/lib/market/providers/deriv';
import { pickInterval } from '@/lib/market/providers/types';
import { clearMarketCaches, getCandles, getQuotes } from '@/lib/market/server/service';
import { findSymbol, SYMBOLS } from '@/lib/market/symbols';
import { requireTimeframe, timeframeSeconds } from '@/lib/market/timeframes';
import type { CandleResponse } from '@/lib/market/types';

const DAY = 86_400;
const at = (date: string) => Date.parse(`${date}T00:00:00Z`) / 1000;
/** Friday 2026-11-27. */
const NOW = at('2026-11-27') + 12 * 3600;

const weekend = (time: number) => [0, 6].includes(new Date(time * 1000).getUTCDay());

/** Distinct, predictable prices per day so roll-ups can be checked exactly. */
function bar(time: number, step: number) {
  const n = Math.floor(time / step) % 1000;
  return { epoch: time, open: 100 + n, high: 105 + n, low: 95 + n, close: 101 + n };
}

interface Fake {
  url: string;
  requests: any[];
  sockets: ServerSocket[];
  /** History starts here. */
  first: number;
  closedMarket: boolean;
  push(message: object): void;
  close(): Promise<void>;
}

async function fakeDeriv(): Promise<Fake> {
  const server = new WebSocketServer({ port: 0 });
  await new Promise((resolve) => server.once('listening', resolve));
  const fake: Fake = {
    url: `ws://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests: [],
    sockets: [],
    first: at('2020-01-01'),
    closedMarket: false,
    push: (message) => fake.sockets.forEach((s) => s.send(JSON.stringify(message))),
    close: () => new Promise((resolve) => {
      fake.sockets.forEach((s) => s.terminate());
      server.close(() => resolve());
    }),
  };
  server.on('connection', (socket) => {
    fake.sockets.push(socket);
    socket.on('message', (raw) => {
      const request = JSON.parse(String(raw));
      fake.requests.push(request);
      const reply = (body: object) => socket.send(JSON.stringify({ req_id: request.req_id, echo_req: request, ...body }));
      if (request.forget || request.ping) return;
      if (request.ticks) {
        if (request.ticks === 'frxBAD') return reply({ error: { code: 'InvalidSymbol', message: 'Symbol is invalid.' }, msg_type: 'tick' });
        return reply({ msg_type: 'tick', subscription: { id: `t-${request.ticks}` }, tick: { symbol: request.ticks, epoch: NOW, quote: 1.5, bid: 1.4999, ask: 1.5001 } });
      }
      const symbol: string = request.ticks_history;
      if (symbol === 'frxNZDJPY') return reply({ error: { code: 'InvalidSymbol', message: `Symbol ${symbol} is invalid.` }, msg_type: 'candles' });
      if (request.subscribe && fake.closedMarket) return reply({ error: { code: 'MarketIsClosed', message: 'This market is presently closed.' }, msg_type: 'candles' });
      const step: number = request.granularity;
      const end = request.end === 'latest' ? NOW : Number(request.end);
      const candles = [];
      for (let t = Math.floor(end / step) * step; t >= fake.first && candles.length < request.count; t -= step) {
        if (!weekend(t)) candles.push(bar(t, step));
      }
      reply({ msg_type: 'candles', candles: candles.reverse(), pip_size: 5, ...(request.subscribe ? { subscription: { id: `c-${symbol}` } } : {}) });
    });
  });
  return fake;
}

let fake: Fake;
const history = () => fake.requests.filter((r) => r.ticks_history);

beforeEach(async () => {
  fake = await fakeDeriv();
  vi.stubEnv('DERIV_WS_URL', fake.url);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW * 1000);
  clearMarketCaches();
  resetDeriv();
});

afterEach(async () => {
  resetDeriv();
  await fake.close();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const request = (tf: string, limit: number, extra = {}) =>
  ({ symbol: 'DERIV:EURUSD', timeframe: requireTimeframe(tf), limit, ...extra });

describe('protocol', () => {
  it('reads numeric history and string stream prices', () => {
    expect(parseDerivCandles([{ epoch: 60, open: 1, high: 2, low: 0.5, close: 1.5 }])).toEqual([
      { time: 60, open: 1, high: 2, low: 0.5, close: 1.5, volume: 0 },
    ]);
    expect(parseDerivOhlc({ open_time: 120, epoch: 150, open: '1.1', high: '1.2', low: '1.0', close: '1.15' }))
      .toEqual({ time: 120, open: 1.1, high: 1.2, low: 1, close: 1.15, volume: 0 });
    expect(parseDerivOhlc({ open_time: 120, open: '1.1' })).toBeNull();
    expect(parseDerivTick({ epoch: 5, quote: '2', bid: 1.9 })).toEqual({ time: 5, price: 2, bid: 1.9, ask: null });
  });

  it('does not treat a missing price as zero', () => {
    expect(parseDerivCandles([{ epoch: 60, open: null, high: 2, low: 0.5, close: 1.5 }])[0].open).toBeNaN();
  });

  it('asks for the latest bars by default', () => {
    expect(candleRequest({ symbol: 'frxEURUSD', granularity: 60, count: 2 })).toEqual({
      ticks_history: 'frxEURUSD', style: 'candles', granularity: 60, count: 2, end: 'latest', adjust_start_time: 1,
    });
  });
});

describe('timeframes Deriv does not offer', () => {
  const pick = (tf: string) => pickInterval(deriv.intervals, requireTimeframe(tf), requireTimeframe, timeframeSeconds);

  it('builds weeks, months, quarters and years from daily bars', () => {
    for (const tf of ['1W', '1M', '3M', '12M']) {
      expect(pick(tf)).toMatchObject({ interval: { timeframe: '1D', code: '86400' }, exact: false });
    }
  });

  it('builds other intervals from the largest that divides them, and has no seconds', () => {
    expect(pick('45m')!.interval.timeframe).toBe('15m');
    expect(pick('3h')!.interval.timeframe).toBe('1h');
    expect(pick('6h')!.interval.timeframe).toBe('2h');
    expect(pick('12h')!.interval.timeframe).toBe('4h');
    expect(pick('5s')).toBeNull();
  });
});

describe('history', () => {
  it('serves forex from Deriv without a key', async () => {
    const result = await getCandles(request('1h', 10));
    expect(result).toMatchObject({ source: 'deriv', sourceSymbol: 'frxEURUSD', live: { kind: 'deriv-ws' }, nativeInterval: '3600' });
    expect(result.candles).toHaveLength(10);
  });

  it('rolls daily bars into weeks that open on Monday', async () => {
    const result = await getCandles(request('1W', 5));
    expect(result.aggregatedFrom).toBe('1D');
    expect(result.nativeInterval).toBe('86400');
    const week = result.candles.at(-2)!;
    expect(week.time).toBe(at('2026-11-16'));
    const days = ['16', '17', '18', '19', '20'].map((d) => bar(at(`2026-11-${d}`), DAY));
    expect(week).toEqual({
      time: at('2026-11-16'),
      open: days[0].open,
      high: Math.max(...days.map((d) => d.high)),
      low: Math.min(...days.map((d) => d.low)),
      close: days[4].close,
      volume: 0,
    });
    expect(result.forming.map((c) => c.time)).toEqual(['23', '24', '25', '26', '27'].map((d) => at(`2026-11-${d}`)));
  });

  it('rolls daily bars into calendar months', async () => {
    const result = await getCandles(request('1M', 6));
    const october = result.candles.find((c) => c.time === at('2026-10-01'))!;
    expect(october.open).toBe(bar(at('2026-10-01'), DAY).open);
    expect(october.close).toBe(bar(at('2026-10-30'), DAY).close);
    expect(result.candles.at(-1)!.time).toBe(at('2026-11-01'));
    expect(history().every((r) => r.granularity === DAY)).toBe(true);
  });

  it('pages backwards without overlap and stops where history starts', async () => {
    fake.first = at('2026-09-01');
    const first = await getCandles(request('1D', 20));
    const older = await getCandles(request('1D', 100, { before: first.candles[0].time }));
    expect(older.candles.at(-1)!.time).toBeLessThan(first.candles[0].time);
    expect(older.candles[0].time).toBe(at('2026-09-01'));
    const none = await getCandles(request('1D', 100, { before: older.candles[0].time }));
    expect(none).toMatchObject({ candles: [], hasMore: false });
  });

  it('keeps a whole first month once there is nothing older', async () => {
    fake.first = at('2026-09-01');
    const result = await getCandles(request('1M', 12));
    expect(result.candles.map((c) => c.time)).toEqual([at('2026-09-01'), at('2026-10-01'), at('2026-11-01')]);
    expect(result.hasMore).toBe(false);
  });

  it('steps back over a weekend when paging', async () => {
    const monday = at('2026-11-23');
    const result = await getCandles(request('1h', 5, { before: monday }));
    expect(result.candles.at(-1)!.time).toBe(at('2026-11-20') + 23 * 3600);
  });

  it('reports an unknown symbol once and then stops asking', async () => {
    const ask = () => getCandles({ ...request('1h', 5), symbol: 'DERIV:NZDJPY' });
    await expect(ask()).rejects.toMatchObject({ code: 'unsupported', message: expect.stringContaining('frxNZDJPY') });
    await expect(ask()).rejects.toMatchObject({ code: 'unsupported' });
    expect(history()).toHaveLength(1);
  });

  it('fails cleanly when Deriv cannot be reached, and recovers', async () => {
    vi.stubEnv('DERIV_WS_URL', 'ws://127.0.0.1:1');
    await expect(getCandles(request('1h', 5))).rejects.toMatchObject({ code: 'upstream' });
    vi.stubEnv('DERIV_WS_URL', fake.url);
    await expect(getCandles(request('1h', 5))).resolves.toMatchObject({ source: 'deriv' });
  });

  it('reconnects after the connection drops', async () => {
    await getCandles(request('1h', 5));
    const first = fake.sockets[0];
    const closed = new Promise((resolve) => first.once('close', resolve));
    first.terminate();
    await closed;
    await new Promise((resolve) => setTimeout(resolve, 50));
    await expect(getCandles(request('4h', 5))).resolves.toMatchObject({ source: 'deriv' });
    expect(fake.sockets).toHaveLength(2);
  });

  it('can be switched off', async () => {
    vi.stubEnv('DISABLE_DERIV', 'true');
    await expect(getCandles(request('1h', 5))).rejects.toMatchObject({ code: 'not_configured' });
  });
});

describe('watchlist quotes', () => {
  it('subscribes once and then answers from the stream', async () => {
    const [first] = await getQuotes(['DERIV:EURUSD']);
    const friday = bar(at('2026-11-27'), DAY);
    const thursday = bar(at('2026-11-26'), DAY);
    expect(first).toMatchObject({ source: 'deriv', price: friday.close, change: friday.close - thursday.close, bid: 1.4999, ask: 1.5001 });
    const sent = fake.requests.length;

    fake.push({ msg_type: 'ohlc', req_id: history()[0].req_id, subscription: { id: 'c-frxEURUSD' }, ohlc: { open_time: friday.epoch, open: '1', high: '9999', low: '1', close: '4321' } });
    await new Promise((resolve) => setTimeout(resolve, 50));
    clearMarketCaches();
    const [next] = await getQuotes(['DERIV:EURUSD']);
    expect(next.price).toBe(4321);
    expect(next.change).toBe(4321 - thursday.close);
    expect(fake.requests).toHaveLength(sent);
  });

  it('reads a closed market once without a stream', async () => {
    fake.closedMarket = true;
    const [quote] = await getQuotes(['DERIV:EURUSD']);
    expect(quote.price).toBe(bar(at('2026-11-27'), DAY).close);
    expect(quote.bid).toBeNull();
    clearMarketCaches();
    await getQuotes(['DERIV:EURUSD']);
    expect(history()).toHaveLength(2); // the refused subscription, then one read
  });

  it('says when a symbol is not offered', async () => {
    const [quote] = await getQuotes(['DERIV:NZDJPY']);
    expect(quote).toMatchObject({ price: null, error: expect.stringContaining('invalid') });
  });
});

describe('symbol mapping', () => {
  const code = (ticker: string) => SYMBOLS.find((s) => s.id === `DERIV:${ticker}`)?.code;

  it('covers forex, metals, indices and the two crypto markets', () => {
    expect(code('GBPJPY')).toBe('frxGBPJPY');
    expect(code('XAUUSD')).toBe('frxXAUUSD');
    expect(code('NAS100')).toBe('OTC_NDX');
    expect(code('BTCUSD')).toBe('cryBTCUSD');
    expect(code('USOIL')).toBeUndefined();
    // Pairs Deriv does not list are offered at Capital.com instead.
    expect(findSymbol('CADJPY')!.id).toBe('CAPITAL:CADJPY');
    expect(SYMBOLS.filter((s) => s.category === 'forex' && s.source === 'deriv')).toHaveLength(25);
    expect(code('AAPL')).toBeUndefined();
  });
});

describe('live transport', () => {
  function open() {
    const sent: any[] = [];
    const socket: SocketLike = {
      send: (data) => void sent.push(JSON.parse(String(data))),
      close: vi.fn(), onopen: null, onmessage: null, onclose: null, onerror: null,
    };
    const handlers: LiveHandlers = {
      onOpen: vi.fn(), onBar: vi.fn(), onTick: vi.fn(), onAlive: vi.fn(), onDrop: vi.fn(), onMarketClosed: vi.fn(),
    };
    const stop = derivTransport('frxEURUSD', '86400', () => socket)(handlers);
    const message = (body: object) => socket.onmessage!({ data: JSON.stringify(body) } as MessageEvent);
    socket.onopen!({} as Event);
    return { sent, socket, handlers, stop, message };
  }

  it('subscribes to candles and quotes, and forwards both', () => {
    const t = open();
    expect(t.sent[0]).toMatchObject({ ticks_history: 'frxEURUSD', granularity: 86400, subscribe: 1, req_id: 1 });
    expect(t.sent[1]).toMatchObject({ ticks: 'frxEURUSD', subscribe: 1, req_id: 2 });
    t.message({ msg_type: 'candles', req_id: 1, candles: [bar(DAY * 10, DAY)] });
    t.message({ msg_type: 'ohlc', req_id: 1, ohlc: { open_time: DAY * 11, open: '1', high: '2', low: '0.5', close: '1.5' } });
    t.message({ msg_type: 'tick', req_id: 2, tick: { epoch: DAY * 11, quote: 1.5, bid: 1.4, ask: 1.6 } });
    expect(t.handlers.onBar).toHaveBeenCalledTimes(2);
    expect(t.handlers.onTick).toHaveBeenCalledWith({ time: DAY * 11, price: Number.NaN, bid: 1.4, ask: 1.6 });
    t.stop();
  });

  it('ignores a refused quote stream but drops on a refused candle stream', () => {
    const t = open();
    t.message({ req_id: 2, error: { code: 'AlreadySubscribed' } });
    expect(t.handlers.onDrop).not.toHaveBeenCalled();
    t.message({ req_id: 1, error: { code: 'RateLimit' } });
    expect(t.handlers.onDrop).toHaveBeenCalledOnce();
    expect(t.socket.close).toHaveBeenCalled();
  });

  it('reports a closed market separately', () => {
    const t = open();
    t.message({ req_id: 1, error: { code: 'MarketIsClosed' } });
    expect(t.handlers.onMarketClosed).toHaveBeenCalledOnce();
    expect(t.handlers.onDrop).not.toHaveBeenCalled();
  });

  it('keeps the current week up to date from live daily bars', async () => {
    vi.useRealTimers();
    const monday = at('2026-11-23');
    const forming = [{ time: monday, open: 10, high: 12, low: 9, close: 11, volume: 0 }];
    const response: CandleResponse = {
      candles: [{ ...forming[0] }], source: 'deriv', sourceSymbol: 'frxEURUSD', hasMore: false,
      aggregatedFrom: '1D', forming, nativeInterval: '86400', live: { kind: 'deriv-ws' }, rejected: 0,
    };
    let live!: LiveHandlers;
    const info: FeedInfo[] = [];
    const updates: number[][] = [];
    const feed = new ChartFeed('EURUSD', '1W', {
      onReset: () => undefined, onMerge: () => undefined, onQuote: () => undefined,
      onInfo: (i) => info.push(i),
      onUpdate: (c) => updates.push([c.time, c.open, c.high, c.low, c.close]),
    }, {
      fetchCandles: () => Promise.resolve(response),
      transport: () => (handlers) => { live = handlers; return () => undefined; },
      now: () => (monday + 2 * DAY) * 1000,
    });
    await feed.start();
    live.onOpen();
    live.onBar({ time: monday + DAY, open: 11, high: 15, low: 8, close: 14, volume: 0 });
    live.onBar({ time: monday + 7 * DAY, open: 20, high: 21, low: 19, close: 20.5, volume: 0 });
    expect(updates).toEqual([[monday, 10, 15, 8, 14], [monday + 7 * DAY, 20, 21, 19, 20.5]]);
    live.onMarketClosed!();
    expect(info.at(-1)!.status).toBe('closed');
    feed.dispose();
  });
});
