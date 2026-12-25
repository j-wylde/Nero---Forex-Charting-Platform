import { describe, expect, it } from 'vitest';
import * as m from '@/lib/indicators/math';
import { requireTimeframe } from '@/lib/market/timeframes';
import type { Candle } from '@/lib/market/types';
import { ChartScripts } from '@/lib/script/chartRunner';
import type { BrokerSettings } from '@/lib/script/lang/broker';
import { declaredOverlay } from '@/lib/script/model';
import { runScript, type RunRequest, type RunSuccess } from '@/lib/script/run';
import { TEMPLATES } from '@/lib/script/templates';
import fixture from './fixtures/candles.json';

const candles = fixture.candles as Candle[];

const request = (source: string, data: Candle[] = candles, extra: Partial<RunRequest> = {}): RunRequest => ({
  source, candles: data, symbol: 'BTCUSD', timeframe: requireTimeframe('1h'), precision: 2, forexDay: false, inputs: {}, ...extra,
});

function ok(source: string, data?: Candle[], extra?: Partial<RunRequest>): RunSuccess {
  const result = runScript(request(source, data, extra));
  if (!result.ok) throw new Error(`line ${result.error.line}: ${result.error.message}`);
  return result;
}

const error = (source: string, extra?: Partial<RunRequest>) => {
  const result = runScript(request(source, candles, extra));
  if (result.ok) throw new Error('Expected the script to fail');
  return result.error;
};

const plot = (result: RunSuccess, title: string) => result.drawing.plots.find((p) => p.title === title)!.values;

function same(actual: number[], expected: number[], from = 0, tolerance = 1e-8) {
  let compared = 0;
  for (let i = from; i < expected.length; i += 1) {
    if (Number.isNaN(expected[i])) continue;
    expect(Math.abs(actual[i] - expected[i]), `bar ${i}: ${actual[i]} vs ${expected[i]}`).toBeLessThan(tolerance);
    compared += 1;
  }
  expect(compared).toBeGreaterThan(50);
}

describe('script language', () => {
  it('computes built-ins that agree with the indicator library', () => {
    const result = ok(`indicator("Check")
plot(ta.sma(close, 20), "sma")
plot(ta.rsi(close, 14), "rsi")
plot(ta.wma(close, 20), "wma")
plot(ta.atr(14), "atr")
plot(ta.highest(high, 10), "hh")
[macd, signal, hist] = ta.macd(close, 12, 26, 9)
plot(macd, "macd")
`);
    const close = candles.map((c) => c.close);
    same(plot(result, 'sma'), m.sma(close, 20));
    same(plot(result, 'rsi'), m.rsi(close, 14));
    same(plot(result, 'wma'), m.wma(close, 20));
    same(plot(result, 'atr'), m.atr(candles.map((c) => c.high), candles.map((c) => c.low), close, 14), 100, 1e-6);
    same(plot(result, 'hh'), m.highest(candles.map((c) => c.high), 10));
    same(plot(result, 'macd'), m.map2(m.ema(close, 12), m.ema(close, 26), (a, b) => a - b), 250, 1e-6);
  });

  it('keeps var values, reads history and runs functions and loops', () => {
    const result = ok(`indicator("Language")
var count = 0
count += 1
average(src, n) =>
    total = 0.0
    for i = 0 to n - 1
        total += src[i]
    total / n
plot(count, "count")
plot(close[1], "previous")
plot(average(close, 5), "loop")
plot(ta.sma(close, 5), "builtin")
values = array.new_float(0)
for i = 0 to 4
    values.push(close[i])
plot(array.avg(values), "array")
k = 0
while k < 3
    k += 1
plot(k > 2 ? 1 : 0, "while")
`);
    expect(plot(result, 'count').slice(0, 3)).toEqual([1, 2, 3]);
    expect(plot(result, 'previous')[0]).toBeNaN();
    expect(plot(result, 'previous')[10]).toBe(candles[9].close);
    same(plot(result, 'loop'), plot(result, 'builtin'), 4);
    same(plot(result, 'array'), plot(result, 'builtin'), 4);
    expect(plot(result, 'while')[0]).toBe(1);
  });

  it('keeps separate state for each place a function is called from', () => {
    const result = ok(`indicator("Sites")
smooth(src, n) => ta.sma(src, n)
plot(smooth(close, 5), "five")
plot(smooth(close, 20), "twenty")
`);
    const close = candles.map((c) => c.close);
    same(plot(result, 'five'), m.sma(close, 5));
    same(plot(result, 'twenty'), m.sma(close, 20));
  });

  it('exposes inputs and applies chosen values within their limits', () => {
    const source = `indicator("Inputs", overlay=true)
n = input.int(10, "Length", minval=2, maxval=50)
src = input.source(close, "Source")
plot(ta.sma(src, n), "ma")
`;
    const defaults = ok(source);
    expect(defaults.drawing.overlay).toBe(true);
    expect(defaults.inputs.map((i) => [i.title, i.type, i.defaultValue])).toEqual([['Length', 'int', 10], ['Source', 'source', 'close']]);
    const changed = ok(source, candles, { inputs: { Length: 500, Source: 'high' } });
    same(plot(changed, 'ma'), m.sma(candles.map((c) => c.high), 50));
  });

  it('draws shapes, levels, colours and alert conditions', () => {
    const result = ok(`indicator("Marks", overlay=true)
up = close > open
plotshape(up, style=shape.triangleup, location=location.belowbar, color=color.green)
hline(100, "Hundred")
bgcolor(up ? color.new(color.green, 90) : na)
plot(close, "c", color=up ? color.green : color.red)
alertcondition(up, "Up bar", "Closed higher")
`);
    const rising = candles.filter((c) => c.close > c.open).length;
    expect(result.drawing.shapes).toHaveLength(rising);
    expect(result.drawing.backgrounds).toHaveLength(rising);
    expect(result.drawing.levels).toEqual([{ price: 100, title: 'Hundred', color: '#787b86' }]);
    expect(result.drawing.plots[0].colors).toHaveLength(candles.length);
    expect(result.alerts[0]).toMatchObject({ title: 'Up bar', message: 'Closed higher' });
    expect(result.alerts[0].times).toEqual(candles.slice(-500).filter((c) => c.close > c.open).map((c) => c.time));
  });

  it('reports pivots only after the confirming bars', () => {
    const result = ok(`indicator("Pivot")
plot(ta.pivothigh(high, 3, 3), "p")
`);
    plot(result, 'p').forEach((value, i) => {
      if (Number.isNaN(value)) return;
      expect(value).toBe(candles[i - 3].high);
      expect(value).toBe(Math.max(...candles.slice(i - 6, i + 1).map((c) => c.high)));
    });
  });

  it('locates syntax and runtime errors', () => {
    expect(error('indicator("x")\nplot(close,').line).toBe(2);
    expect(error('indicator("x")\n\nplot(missing)')).toMatchObject({ line: 3, message: 'Unknown name “missing”' });
    expect(error('plot(close[-1])').message).toContain('future');
    expect(error('x = 1\nx = 2').line).toBe(2);
    expect(error('strategy.entry("a", strategy.long)').message).toContain('strategy()');
  });

  it('cannot reach the host environment', () => {
    for (const name of ['window', 'globalThis', 'process', 'constructor', '__proto__', 'toString']) {
      expect(error(`plot(${name})`).message).toContain('Unknown name');
    }
    for (const call of ['eval("1")', 'fetch("https://example.com")', 'Function("return 1")', 'constructor()', 'toString()']) {
      expect(error(call).message).toContain('Unknown function');
    }
  });

  it('stops runaway work', () => {
    expect(error('while true\n    x = 1').message).toContain('loop');
    expect(error('x = 0\nfor i = 0 to 1000000000\n    x := i').message).toContain('loop');
    expect(error('a = array.new_float(100000)').message).toContain('Arrays');
    expect(error('s = "aaaaaaaaaa"\nfor i = 0 to 20\n    s := s + s').message).toContain('too long');
    expect(error('f(x) => f(x)\ny = f(1)').message).toContain('call themselves');
    expect(error(`plot(${'('.repeat(500)}1${')'.repeat(500)})`).message).toContain('nested');
    expect(error('x = 0\nfor i = 0 to 90000\n    x += i', { limits: { steps: 100_000 } }).message).toContain('too much work');
    expect(error('x'.repeat(30_000)).message).toContain('limited');
  });
});

describe('chart scripts', () => {
  it('runs after data arrives and drops results for data that was replaced', async () => {
    const seen: number[] = [];
    const runner = new ChartScripts((renders) => seen.push(renders.length), async (r) => runScript(r));
    runner.configure([{ uid: 'a', source: 'plot(close)', inputs: {} }], { symbol: 'BTCUSD', timeframe: '1h', precision: 2, forexDay: false });
    runner.update(candles.slice(0, 100));
    await new Promise((r) => setTimeout(r, 30));
    expect(seen).toEqual([1]);
    runner.update([]);
    expect(seen).toEqual([1, 0]);
    runner.dispose();
  });
});

// ---------------------------------------------------------------- strategy

/** Hourly bars from [open, high, low, close] rows. */
const bars = (...rows: Array<[number, number, number, number]>): Candle[] =>
  rows.map(([open, high, low, close], i) => ({ time: 1_700_000_000 + i * 3600, open, high, low, close, volume: 1 }));

const test = (body: string, data: Candle[], broker: Partial<BrokerSettings> = {}) =>
  ok(`strategy("T")\n${body}`, data, { broker: { sizing: 'fixed', sizeValue: 1, ...broker } }).strategy!;

describe('strategy fills', () => {
  const flat = bars([100, 101, 99, 100], [102, 103, 101, 102], [104, 106, 103, 105], [105, 107, 104, 106], [106, 108, 105, 107]);

  it('fills market orders at the next open', () => {
    const s = test(`if bar_index == 0
    strategy.entry("L", strategy.long)
if bar_index == 2
    strategy.close("L")`, flat);
    expect(s.trades).toHaveLength(1);
    expect(s.trades[0]).toMatchObject({ entryPrice: 102, exitPrice: 105, pnl: 3, reason: 'close', entryTime: flat[1].time, exitTime: flat[3].time });
    expect(s.equity.at(-1)!.equity).toBeCloseTo(10_003);
  });

  it('assumes the stop when one bar reaches stop and target', () => {
    const data = bars([100, 100, 100, 100], [100, 101, 99, 100], [100, 111, 89, 100], [100, 100, 100, 100]);
    const s = test(`if bar_index == 0
    strategy.entry("L", strategy.long)
strategy.exit("X", "L", stop=90, limit=110)`, data);
    expect(s.trades[0]).toMatchObject({ exitPrice: 90, reason: 'stop' });
  });

  it('fills a gapped stop at the open and measures ticks from the entry', () => {
    const data = bars([100, 100, 100, 100], [100, 101, 99, 100], [80, 82, 79, 81], [81, 81, 81, 81]);
    const s = test(`if bar_index == 0
    strategy.entry("L", strategy.long)
strategy.exit("X", "L", loss=500)`, data);
    expect(s.trades[0]).toMatchObject({ exitPrice: 80, reason: 'stop' });
  });

  it('never takes profit on the bar that filled a stop entry', () => {
    const data = bars([100, 100, 100, 100], [100, 120, 99, 110], [110, 110, 110, 110], [110, 110, 110, 110]);
    const s = test(`if bar_index == 0
    strategy.entry("L", strategy.long, stop=105)
    strategy.exit("X", "L", limit=115, stop=90)`, data);
    expect(s.trades[0].entryPrice).toBe(105);
    expect(s.trades[0].reason).not.toBe('target');
    expect(s.trades[0].exitTime).toBeGreaterThan(data[1].time);
  });

  it('waits for the price on limit orders and charges costs', () => {
    const s = test(`if bar_index == 0
    strategy.entry("L", strategy.long, limit=100)
if bar_index == 3
    strategy.close_all()`, bars([105, 106, 104, 105], [104, 105, 101, 102], [102, 103, 98, 101], [101, 104, 101, 103], [103, 103, 103, 103]), {
      spread: 0.2, slippage: 0.1, commissionType: 'order', commission: 1,
    });
    const [trade] = s.trades;
    expect(trade.entryPrice).toBeCloseTo(100.1); // limit plus half the spread, no slippage
    expect(trade.exitPrice).toBeCloseTo(102.8); // open less half the spread and slippage
    expect(trade.commission).toBe(2);
    expect(trade.pnl).toBeCloseTo(0.7);
  });

  it('trails from the following bar', () => {
    const data = bars([100, 100, 100, 100], [100, 100, 100, 100], [100, 110, 100, 109], [109, 109, 104, 105], [105, 105, 105, 105]);
    const s = test(`if bar_index == 0
    strategy.entry("L", strategy.long)
strategy.exit("X", "L", trail_points=500, trail_offset=500)`, data);
    expect(s.trades[0]).toMatchObject({ exitPrice: 105, reason: 'trail', exitTime: data[3].time });
  });

  it('reverses on an opposite entry and limits pyramiding', () => {
    const s = test(`if bar_index < 3
    strategy.entry("L" + str.tostring(bar_index), strategy.long)
if bar_index == 3
    strategy.entry("S", strategy.short)`, flat);
    expect(s.trades.map((t) => [t.side, t.reason])).toEqual([['long', 'reverse'], ['short', 'end']]);
  });

  it('sizes by risk, caps leverage and needs a stop', () => {
    const risk = test(`if bar_index == 0
    strategy.entry("L", strategy.long)
    strategy.exit("X", "L", stop=92)`, flat, { sizing: 'risk', sizeValue: 1 });
    expect(risk.trades[0].qty).toBeCloseTo(100 / 10); // 1% of 10,000 over a 10 point stop
    const none = ok(`strategy("T")
if bar_index == 0
    strategy.entry("L", strategy.long)`, flat, { broker: { sizing: 'risk', sizeValue: 1 } });
    expect(none.strategy!.trades).toHaveLength(0);
    expect(none.warnings.join()).toContain('stop');
    const capped = test(`if bar_index == 0
    strategy.entry("L", strategy.long)`, flat, { sizeValue: 1000, leverage: 2 });
    expect(capped.trades[0].qty).toBeCloseTo(20_000 / 102);
  });

  it('converts profit for dollar-base pairs', () => {
    const data = bars([150, 150, 150, 150], [150, 150, 150, 150], [151, 151, 151, 151], [151, 151, 151, 151]);
    const result = ok(`strategy("T")
if bar_index == 0
    strategy.entry("L", strategy.long, qty=15100)`, data, { symbol: 'USDJPY', precision: 3 });
    expect(result.strategy!.trades[0].pnl).toBeCloseTo(100);
  });

  it('only trades inside the date range', () => {
    const s = test(`if strategy.opentrades == 0
    strategy.entry("L", strategy.long)`, flat, { from: flat[1].time, to: flat[3].time });
    expect(s.trades[0].entryTime).toBe(flat[2].time);
    expect(s.trades[0]).toMatchObject({ exitTime: flat[3].time, reason: 'end' });
    expect(s.equity).toHaveLength(3);
  });

  it('gives the same trades when later bars are added, so nothing looks ahead', () => {
    const source = `strategy("Cross")
fast = ta.ema(close, 9)
slow = ta.ema(close, 21)
if ta.crossover(fast, slow)
    strategy.entry("L", strategy.long)
if ta.crossunder(fast, slow)
    strategy.entry("S", strategy.short)
strategy.exit("X", loss=3000, profit=6000)`;
    const all = ok(source).strategy!.trades;
    const part = ok(source, candles.slice(0, 300)).strategy!.trades;
    const settled = part.filter((t) => t.reason !== 'end');
    expect(settled.length).toBeGreaterThan(3);
    expect(all.slice(0, settled.length)).toEqual(settled);
  });
});

describe('templates and results', () => {
  it('every template runs on real bars', async () => {
    const { TEMPLATES, BLANK_SCRIPT } = await import('@/lib/script/templates');
    for (const template of TEMPLATES) {
      const result = ok(template.source);
      expect(result.declaration.isStrategy, template.name).toBe(template.kind === 'Strategy');
      if (template.kind === 'Strategy') expect(result.strategy!.trades.length, template.name).toBeGreaterThan(0);
    }
    ok(BLANK_SCRIPT);
  });

  it('summarises trades and drawdown', async () => {
    const { computeMetrics, tradesToCsv } = await import('@/lib/script/metrics');
    const trade = (id: number, pnl: number) => ({
      id, entryId: '=cmd', side: 'long' as const, qty: 1, entryTime: 0, entryPrice: 1, exitTime: 60, exitPrice: 1, pnl, pnlPercent: 0, commission: 1, reason: 'close' as const, bars: 2, runUp: 0, drawdown: 0,
    });
    const day = (n: number, equity: number) => ({ time: n * 86400, equity });
    const equity = Array.from({ length: 30 }, (_, i) => day(i, i === 10 ? 900 : 1000 + i * 5));
    const result = computeMetrics([trade(1, 200), trade(2, -50), trade(3, -50)], equity, 1000, 252);
    expect(result).toMatchObject({ netProfit: 100, grossProfit: 200, grossLoss: 100, profitFactor: 2, payoffRatio: 4, wins: 1, losses: 2, commission: 3 });
    expect(result.maxDrawdown).toBe(145); // from 1045 down to 900
    expect(result.maxDrawdownPercent).toBeCloseTo((145 / 1045) * 100);
    expect(result.sharpe).not.toBeNull();
    expect(computeMetrics([], equity.slice(0, 5), 1000, 252).sharpe).toBeNull();
    expect(tradesToCsv([trade(1, 1)])).toContain(",'=cmd,");
  });
});

describe('where a script says it draws', () => {
  it('matches the interpreter for every template', () => {
    for (const template of TEMPLATES) {
      const result = runScript(request(template.source)) as RunSuccess;
      expect(declaredOverlay(template.source), template.name).toBe(result.drawing.overlay);
    }
  });
  it('uses the defaults of indicator and strategy, and ignores comments', () => {
    expect(declaredOverlay('indicator("a")')).toBe(false);
    expect(declaredOverlay('strategy("a")')).toBe(true);
    expect(declaredOverlay('// overlay=true\nindicator("a")')).toBe(false);
  });
});
