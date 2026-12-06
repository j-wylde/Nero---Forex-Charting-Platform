import { afterEach, describe, expect, it, vi } from 'vitest';
import { CANDLE_TIMEOUT_MS, fetchCandles } from '@/lib/feed/api';
import { MarketError } from '@/lib/market/types';

const stalled = () => vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
  init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
}));

describe('history request timeout', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('reports a request that never answers, so the feed can retry', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', stalled());
    const result = fetchCandles({ symbol: 'BINANCE:BTCUSD', timeframe: '1h', limit: 5 });
    const check = expect(result).rejects.toMatchObject({ code: 'upstream', message: expect.stringMatching(/did not answer/) });
    await vi.advanceTimersByTimeAsync(CANDLE_TIMEOUT_MS + 10);
    await check;
    expect(await result.catch((e) => e)).toBeInstanceOf(MarketError);
  });

  it('keeps an abort by the caller as an abort', async () => {
    vi.stubGlobal('fetch', stalled());
    const caller = new AbortController();
    const result = fetchCandles({ symbol: 'BINANCE:BTCUSD', timeframe: '1h', limit: 5, signal: caller.signal });
    caller.abort();
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('passes a normal answer through', async () => {
    const body = { candles: [], source: 'binance' };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })));
    await expect(fetchCandles({ symbol: 'BINANCE:BTCUSD', timeframe: '1h', limit: 5 })).resolves.toEqual(body);
  });
});
