/**
 * Providers are tested against a stubbed fetch that mimics each vendor's
 * documented response shape. This does not prove the live services behave the
 * same way; `npm run check:providers` does that with real credentials.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as candlesRoute } from '@/app/api/market/candles/route';
import { binance } from '@/lib/market/providers/binance';
import { deriv } from '@/lib/market/providers/deriv';
import { keyedDataAllowed } from '@/lib/market/providers/registry';
import { fetchJson, RateLimiter } from '@/lib/market/server/http';
import { TtlCache } from '@/lib/market/server/cache';
import { clearMarketCaches, getCandles, getQuotes } from '@/lib/market/server/service';
import { requireTimeframe } from '@/lib/market/timeframes';

const calls: string[] = [];
let handler: (url: URL, init?: RequestInit) => Response | Promise<Response>;

beforeEach(() => {
  calls.length = 0;
  clearMarketCaches();
  // Deriv and Capital.com have their own tests; keep this file off the network.
  vi.stubEnv('DISABLE_DERIV', 'true');
  vi.stubEnv('CAPITAL_API_KEY', '');
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
    calls.push(input);
    return Promise.resolve(handler(new URL(input), init));
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const STEP: Record<string, number> = { '1s': 1, '1m': 60, '15m': 900, '1h': 3600 };

/** A Binance-shaped endpoint with a finite history starting at `first`. */
function klines(url: URL, first = 0, now = 1_800_000_000): Response {
  const step = STEP[url.searchParams.get('interval')!];
  const limit = Number(url.searchParams.get('limit'));
  const end = Math.floor(Number(url.searchParams.get('endTime') ?? now * 1000) / 1000);
  const newest = Math.floor(end / step) * step;
  const rows = [];
  for (let t = newest - (limit - 1) * step; t <= newest; t += step) {
    if (t >= first) rows.push([t * 1000, '10', '11', '9', '10.5', '2']);
  }
  return Response.json(rows);
}

const request = (tf: string, limit: number, extra = {}) => ({ symbol: 'BINANCE:BTCUSD', timeframe: requireTimeframe(tf), limit, ...extra });

describe('candle service', () => {
  it('maps BTCUSD to the USDT market and says so', async () => {
    handler = (url) => klines(url);
    const result = await getCandles(request('1h', 5));
    expect(result.sourceSymbol).toBe('BTCUSDT');
    expect(result.candles).toHaveLength(5);
    expect(result.aggregatedFrom).toBeNull();
    expect(result.live).toEqual({ kind: 'binance-ws' });
  });

  it('paginates without gaps or overlaps', async () => {
    handler = (url) => klines(url);
    const first = await getCandles(request('1h', 100));
    const older = await getCandles(request('1h', 100, { before: first.candles[0].time }));
    expect(older.candles.at(-1)!.time).toBe(first.candles[0].time - 3600);
  });

  it('builds 45m from 15m, with complete buckets across pages', async () => {
    handler = (url) => klines(url);
    const first = await getCandles(request('45m', 20));
    expect(first.aggregatedFrom).toBe('15m');
    expect(first.forming.length).toBeGreaterThan(0);
    // Every closed bucket except day-end remainders holds three source bars.
    for (const bar of first.candles.slice(0, -1)) expect(bar.volume).toBeGreaterThanOrEqual(2);
    expect(first.candles[0].volume).toBe(6);
    const older = await getCandles(request('45m', 20, { before: first.candles[0].time }));
    expect(older.candles.at(-1)!.time).toBeLessThan(first.candles[0].time);
    expect(older.candles.at(-1)!.volume).toBe(6);
  });

  it('pages the provider when one request is not enough', async () => {
    handler = (url) => klines(url);
    const result = await getCandles(request('5s', 600));
    expect(result.aggregatedFrom).toBe('1s');
    expect(calls.length).toBe(3);
    expect(result.candles.length).toBeGreaterThanOrEqual(599);
  });

  it('reports the end of history', async () => {
    handler = (url) => klines(url, 1_800_000_000 - 10 * 3600);
    const result = await getCandles(request('1h', 100));
    expect(result.hasMore).toBe(false);
    expect(result.candles.length).toBeLessThanOrEqual(11);
  });

  it('shares identical requests through the cache', async () => {
    handler = (url) => klines(url);
    await Promise.all([getCandles(request('1h', 10)), getCandles(request('1h', 10))]);
    expect(calls).toHaveLength(1);
  });

  it('says what to configure for a broker that is not set up', async () => {
    await expect(getCandles({ ...request('1h', 10), symbol: 'CAPITAL:EURUSD' })).rejects.toMatchObject({
      code: 'not_configured', message: expect.stringContaining('CAPITAL_API_KEY'),
    });
    expect(calls).toEqual([]);
  });

  it('never answers a broker’s market with another broker’s data', async () => {
    handler = () => new Response('', { status: 500 });
    await expect(getCandles(request('1h', 10))).rejects.toMatchObject({ code: 'upstream' });
    expect(calls.every((url) => url.includes('binance'))).toBe(true);
  });

  it('refuses timeframes a broker cannot build', async () => {
    vi.stubEnv('DISABLE_DERIV', 'false');
    await expect(getCandles({ ...request('30s', 10), symbol: 'DERIV:EURUSD' })).rejects.toMatchObject({ code: 'unsupported' });
  });
});

describe('a broker whose history is a rolling window', () => {
  const DAY = 86_400;
  const at = (date: string) => Date.parse(`${date}T00:00:00Z`) / 1000;
  /** Weekdays from Thursday 27 November 2025, with nothing older to give. */
  const days = Array.from({ length: 80 }, (_, i) => at('2025-11-27') + i * DAY)
    .filter((t) => ![0, 6].includes(new Date(t * 1000).getUTCDay()))
    .map((time, i) => ({ time, open: 100 + i, high: 101 + i, low: 99 + i, close: 100.5 + i, volume: 0 }));

  const load = async (tf: string, bars = days, extra = {}) => {
    vi.stubEnv('DISABLE_DERIV', '');
    vi.spyOn(deriv, 'fetchBars').mockImplementation(async ({ before }) =>
      before && before <= bars[0].time ? { bars: [], hasMore: false } : { bars: bars.filter((c) => !before || c.time < before), hasMore: true });
    return getCandles({ symbol: 'DERIV:EURUSD', timeframe: requireTimeframe(tf), limit: 1000, ...extra });
  };
  afterEach(() => vi.restoreAllMocks());

  it('leaves out the week and month the window cuts through', async () => {
    const weekly = await load('1W');
    expect(weekly.candles[0].time).toBe(at('2025-12-01'));
    clearMarketCaches();
    const monthly = await load('1M');
    expect(monthly.candles[0].time).toBe(at('2025-12-01'));
    expect(monthly.hasMore).toBe(false);
  });

  it('leaves out the cut-off year', async () => {
    const yearly = await load('12M');
    expect(yearly.candles.map((c) => c.time)).toEqual([at('2026-01-01')]);
  });

  it('keeps a first period the history covers from its start', async () => {
    const monthly = await load('1M', days.filter((c) => c.time >= at('2025-12-01')));
    expect(monthly.candles[0].time).toBe(at('2025-12-01'));
  });

  it('returns nothing for an older page holding only the cut-off period', async () => {
    const older = await load('1M', days, { before: at('2025-12-01') });
    expect(older).toMatchObject({ candles: [], hasMore: false });
  });
});

describe('quotes', () => {
  it('Binance quotes', async () => {
    handler = () => Response.json([{ symbol: 'BTCUSDT', lastPrice: '100', priceChange: '1', priceChangePercent: '1.01', bidPrice: '99', askPrice: '101' }]);
    const [quote] = await binance.fetchQuotes([{ id: 'BINANCE:BTCUSD', code: 'BTCUSDT' }]);
    expect(quote).toMatchObject({ price: 100, changePercent: 1.01, bid: 99, ask: 101 });
  });

  it('returns a reason instead of a price when quotes cannot be served', async () => {
    handler = () => new Response('', { status: 500 });
    const quotes = await getQuotes(['BINANCE:BTCUSD', 'CAPITAL:EURUSD', 'NOPE']);
    expect(quotes.map((q) => [q.symbol, q.price])).toEqual([['BINANCE:BTCUSD', null], ['CAPITAL:EURUSD', null]]);
    expect(quotes.every((q) => q.error)).toBe(true);
  });
});

describe('protection', () => {
  it('never puts keys in error messages', async () => {
    handler = () => { throw new Error('boom apikey=SECRET'); };
    await expect(fetchJson('binance', 'https://x.test/?apikey=SECRET')).rejects.not.toHaveProperty('message', expect.stringContaining('SECRET'));
  });
  it('maps vendor rate limits', async () => {
    handler = () => new Response('', { status: 429, headers: { 'retry-after': '7' } });
    await expect(fetchJson('binance', 'https://x.test')).rejects.toMatchObject({ code: 'rate_limited', retryAfter: 7 });
  });
  it('token bucket', () => {
    let now = 0;
    const limiter = new RateLimiter(2, 1, () => now);
    expect([limiter.take(), limiter.take(), limiter.take()]).toEqual([0, 0, 1]);
    now = 1000;
    expect(limiter.take()).toBe(0);
  });
  it('cache expires and does not keep failures', async () => {
    let now = 0;
    const cache = new TtlCache<number>(2, () => now);
    await expect(cache.get('a', 10, () => Promise.reject(new Error('x')))).rejects.toThrow();
    expect(await cache.get('a', 10, async () => 1)).toBe(1);
    expect(await cache.get('a', 10, async () => 2)).toBe(1);
    now = 11;
    expect(await cache.get('a', 10, async () => 3)).toBe(3);
  });
  it('blocks keyed data on a public production deployment', () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(keyedDataAllowed()).toBe(false);
    vi.stubEnv('SITE_ACCESS_PASSWORD', 'x');
    expect(keyedDataAllowed()).toBe(true);
  });
  it.each([
    'symbol=BTCUSD&tf=bad', 'symbol=BTCUSD&tf=1h&limit=100000', 'symbol=BTCUSD&tf=1h&before=-1',
    'symbol=EVIL:BTCUSD&tf=1h', 'symbol=../etc&tf=1h',
  ])('rejects bad API input: %s', async (query) => {
    const response = await candlesRoute(new Request(`http://local/api/market/candles?${query}`));
    expect(response.status).toBe(400);
  });
});
