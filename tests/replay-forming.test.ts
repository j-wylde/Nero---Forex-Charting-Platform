import { describe, expect, it } from 'vitest';
import { baseTimeframe, combineBars, ReplaySession } from '@/lib/replay/session';
import { requireTimeframe } from '@/lib/market/timeframes';
import type { Candle, CandleResponse } from '@/lib/market/types';

const H = 3600;
const T0 = Date.UTC(2026, 2, 1) / 1000;
const bar = (time: number, step: number, i: number): Candle => ({ time, open: 100 + i, high: 101 + i, low: 99 + i, close: 100.5 + i, volume: 1 });
const series = (step: number, count: number) => Array.from({ length: count }, (_, i) => bar(T0 + i * step, step, i));

/** A provider that honours the requested interval, like the real one. */
const source = (data: Record<string, Candle[]>) => async ({ timeframe, limit, before }: { timeframe: string; limit: number; before?: number }): Promise<CandleResponse> => {
  const all = data[timeframe] ?? [];
  const eligible = before ? all.filter((c) => c.time < before) : all;
  const candles = eligible.slice(-limit);
  return { candles, source: 'binance', sourceSymbol: 'X', hasMore: eligible.length > candles.length, aggregatedFrom: null, forming: [], nativeInterval: timeframe, live: { kind: 'poll', seconds: 60 }, rejected: 0 };
};

describe('developing higher-timeframe bar in replay', () => {
  it('picks the finest evenly dividing base interval', () => {
    expect(baseTimeframe(requireTimeframe('6h'))?.id).toBe('1m');
    expect(baseTimeframe(requireTimeframe('1D'))?.id).toBe('5m');
    expect(baseTimeframe(requireTimeframe('1m'))).toBeNull();
  });
  it('combines finer bars into one', () => {
    expect(combineBars(10, [{ time: 10, open: 1, high: 5, low: 0, close: 2, volume: 1 }, { time: 70, open: 2, high: 3, low: -1, close: 4, volume: 2 }]))
      .toEqual({ time: 10, open: 1, high: 5, low: -1, close: 4, volume: 3 });
  });
  it('shows the open 6h bar from its opening time, built only from 1m bars closed by then', async () => {
    const h6 = series(6 * H, 40);
    const m1 = series(60, 40 * 360);
    const forming: Candle[] = [];
    const session = new ReplaySession('X', '6h', {
      onReset: () => undefined, onMerge: () => undefined, onUpdate: () => undefined, onInfo: () => undefined,
      onForming: (c) => forming.push(c),
    }, source({ '6h': h6, '1m': m1 }), () => T0 + 1000 * H);
    const open = T0 + 20 * 6 * H;
    await session.load(open);
    // The bar opened exactly now: nothing of it has closed yet, so nothing is shown.
    expect(forming).toHaveLength(0);
    session.seek(open + 10 * 60);
    await new Promise((r) => setTimeout(r, 20));
    const c = forming.at(-1)!;
    expect(c.time).toBe(open);
    expect(c.open).toBe(m1.find((x) => x.time === open)!.open);
    // Ten 1m bars have closed: the high and low come from those ten only, not the whole 6h.
    const ten = m1.filter((x) => x.time >= open && x.time < open + 600);
    expect(c.high).toBe(Math.max(...ten.map((x) => x.high)));
    expect(c.close).toBe(ten.at(-1)!.close);
    // The closed history never includes it.
    expect(session.visible.at(-1)!.time).toBe(open - 6 * H);
  });
});
