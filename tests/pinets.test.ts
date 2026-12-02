import { describe, expect, it } from 'vitest';
import type { Candle } from '@/lib/market/types';
import { requireTimeframe } from '@/lib/market/timeframes';
import { runPineScript } from '@/lib/script/pinets-runner';
import { BLANK_SCRIPT, TEMPLATES } from '@/lib/script/templates';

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
    expect(rejected).toMatchObject({ ok: false, error: { message: expect.stringContaining('//@version=6') } });
  });
});

describe('the editor templates run on PineTS', () => {
  const bars: Candle[] = Array.from({ length: 400 }, (_, i) => {
    const close = 1.1 + Math.sin(i / 9) * 0.02 + i * 0.00002;
    return { time: 1_700_000_000 + i * 3600, open: close - 0.001, high: close + 0.004, low: close - 0.004, close, volume: 100 + (i % 17) };
  });
  for (const template of TEMPLATES) {
    it(`${template.name} (${template.kind})`, async () => {
      const result = await runPineScript({ ...request(template.source), candles: bars });
      if (!result.ok) throw new Error(`${result.error.message} at line ${result.error.line}`);
      expect(result.declaration.isStrategy).toBe(template.kind === 'Strategy');
      expect(result.warnings.filter((w) => /error|unsupported|not supported/i.test(w))).toEqual([]);
    });
  }
  it('the blank script runs', async () => {
    const result = await runPineScript({ ...request(BLANK_SCRIPT), candles: bars });
    expect(result.ok).toBe(true);
  });
  it('tells the user how to fix a script with no version line', async () => {
    const result = await runPineScript(request('indicator("Old")\nplot(close)'));
    expect(result).toMatchObject({ ok: false, error: { line: 1, message: expect.stringContaining('//@version=6') } });
  });
});

describe('script errors', () => {
  it('report the line PineTS found', async () => {
    const result = await runPineScript(request('//@version=6\nindicator("x")\nplot(nothing)\n'));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.line).toBeGreaterThanOrEqual(1);
    const reserved = await runPineScript(request('//@version=6\nindicator("x")\nrange = 1\nplot(close)\n'));
    expect(reserved).toMatchObject({ ok: false, error: { line: 3, message: expect.stringContaining('range') } });
  });
});

describe('strategy tester settings reach PineTS', () => {
  // A price near 62,000 cannot be bought as one contract with 10,000 of capital.
  const btc: Candle[] = Array.from({ length: 500 }, (_, i) => {
    const close = 62_000 + Math.sin(i / 9) * 1500 + Math.sin(i / 3) * 250;
    return { time: 1_700_000_000 + i * 3600, open: close - 40, high: close + 150, low: close - 150, close, volume: 10 };
  });
  const ema = TEMPLATES.find((t) => t.id === 'ema-strategy')!.source;
  const run = (broker?: Record<string, unknown>) => runPineScript({ ...request(ema), candles: btc, precision: 2, broker: broker as never });

  it('the EMA strategy trades on a six-figure price with its own default size', async () => {
    const result = await run();
    expect(result.ok && result.strategy?.trades.length).toBeGreaterThan(3);
  });

  it('uses the tester capital, sizing and commission, and reports what it cannot do', async () => {
    const base = await run({ initialCapital: 50_000, sizing: 'fixed', sizeValue: 0.5, commissionType: 'percent', commission: 0.1, spread: 0.0001 });
    if (!base.ok || !base.strategy) throw new Error('did not run');
    expect(base.strategy.equity[0].equity).toBeCloseTo(50_000, 0);
    expect(base.strategy.trades[0].qty).toBeCloseTo(0.5, 6);
    expect(base.strategy.trades[0].commission).toBeGreaterThan(0);
    expect(base.warnings.some((w) => /Spread is not applied/.test(w))).toBe(true);
    const risk = await run({ sizing: 'risk', sizeValue: 1 });
    expect(risk.ok && risk.warnings.some((w) => /Risk % sizing/.test(w))).toBe(true);
  });

  it('keeps to the chosen date range', async () => {
    const from = btc[200].time;
    const to = btc[400].time;
    const result = await run({ from, to });
    if (!result.ok || !result.strategy) throw new Error('did not run');
    expect(result.strategy.trades.length).toBeGreaterThan(0);
    expect(result.strategy.trades.every((t) => t.entryTime >= from && t.exitTime <= to)).toBe(true);
    expect(result.strategy.equity.at(-1)!.time).toBeLessThanOrEqual(to);
    const empty = await run({ from: btc[499].time + 10, to: btc[499].time + 20 });
    expect(empty.ok && empty.strategy?.trades).toEqual([]);
    expect(await run({ from: 1, to: 2 })).toMatchObject({ ok: false });
  });
});
