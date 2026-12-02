import { describe, expect, it } from 'vitest';
import type { Candle } from '@/lib/market/types';
import { requireTimeframe } from '@/lib/market/timeframes';
import { runPineScript } from '@/lib/script/pinets-runner';

const candles: Candle[] = Array.from({ length: 60 }, (_, i) => {
  const close = 1 + i * 0.01;
  return { time: 1_700_000_000 + i * 3600, open: close - 0.005, high: close + 0.01, low: close - 0.01, close, volume: 100 + i };
});
const request = (source: string) => ({
  source, candles, symbol: 'EURUSD', timeframe: requireTimeframe('1h'), precision: 5, forexDay: true, inputs: {},
});

describe('PineTS app adapter', () => {
  it('executes a versioned indicator on the supplied broker candles', async () => {
    const result = await runPineScript(request(`//@version=6
indicator("SMA", overlay=true)
length = input.int(10, "Length")
plot(ta.sma(close, length), "Average", color=color.blue)
`));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.drawing.plots[0].title).toBe('Average');
    expect(result.drawing.plots[0].values).toHaveLength(candles.length);
    expect(result.inputs[0]).toMatchObject({ title: 'Length', type: 'int', defaultValue: 10 });
  });

  it('runs strategies and maps PineTS closed trades', async () => {
    const result = await runPineScript(request(`//@version=6
strategy("Cross", overlay=true, default_qty_type=strategy.fixed, default_qty_value=1)
if bar_index == 2
    strategy.entry("Long", strategy.long)
if bar_index == 8
    strategy.close("Long")
plot(close)
`));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.strategy).not.toBeNull();
    expect(result.strategy?.trades.length).toBeGreaterThan(0);
    expect(result.strategy?.equity).toHaveLength(candles.length);
  });

  it('returns Pine alert events and rejects markerless/custom-language scripts', async () => {
    const result = await runPineScript(request(`//@version=6
indicator("Alert")
alertcondition(close > open, "Up candle", "Price rose")
plot(close)
`));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.alerts.some((alert) => alert.title === 'Up candle')).toBe(true);
    const rejected = await runPineScript(request('plot(close)'));
    expect(rejected).toMatchObject({ ok: false, error: { message: expect.stringContaining('explicit //@version') } });
  });
});
