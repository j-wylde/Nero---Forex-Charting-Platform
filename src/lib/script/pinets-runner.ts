import { Indicator, PineTS } from 'pinets';
import type { Candle } from '@/lib/market/types';
import { timeframeSeconds, type Timeframe } from '@/lib/market/timeframes';
import { tickerOf } from '@/lib/market/symbols';
import { MAX_SOURCE, type InputValue } from './model';
import type { LevelOutput, PlotOutput, ScriptDrawing, ShapeOutput } from './output';
import type { BrokerSettings, EquityPoint, Trade } from './lang/broker';
import type { ScriptInput } from './lang/interpreter';
import type { AlertSignal, RunRequest, RunResult, RunSuccess } from './run';

const MAX_BARS = 10_000;
const MAX_ALERTS = 2_000;
const MAX_PLOTS = 64;
const DEFAULT_MAX_LOOPS = 500_000;

type PinePlotPoint = { time?: number; value?: unknown; options?: Record<string, unknown> };
type PinePlot = { title?: string; data?: PinePlotPoint[]; options?: Record<string, unknown> };
type PineAlert = { type?: string; title?: string; message?: string; time?: number; bar_index?: number };
type PineTrade = {
  entry_id?: string; entry_price?: number; entry_time?: number; entry_bar_index?: number;
  exit_id?: string; exit_price?: number; exit_time?: number; exit_bar_index?: number;
  size?: number; profit?: number; commission?: number; max_runup?: number; max_drawdown?: number;
  status?: string; exit_comment?: string;
};
type PineContext = {
  indicator?: { title?: string; overlay?: boolean };
  strategy?: {
    config?: Record<string, unknown>;
    closedtrades?: PineTrade[];
    opentrades?: PineTrade[];
    equity?: number;
    initial_capital?: number;
    netprofit?: number;
    position_size?: number;
  };
  plots?: Record<string, PinePlot>;
  alerts?: PineAlert[];
  logs?: unknown[];
  warnings?: Array<{ message?: string }>;
};

const failure = (message: string, line = 1, column = 1): RunResult => ({
  ok: false,
  error: { message, line, column },
});

function pineTimeframe(tf: Timeframe): string {
  if (tf.unit === 's') return `${tf.count}S`;
  if (tf.unit === 'm') return String(tf.count);
  if (tf.unit === 'h') return String(tf.count * 60);
  if (tf.unit === 'D' || tf.unit === 'W' || tf.unit === 'M') return tf.count === 1 ? tf.unit : `${tf.count}${tf.unit}`;
  return String(Math.round(timeframeSeconds(tf) / 60));
}

function asColor(value: unknown, fallback = '#2962ff'): string {
  return typeof value === 'string' && value.length ? value : fallback;
}

function asStyle(value: unknown): PlotOutput['style'] {
  const style = String(value ?? 'line').replace(/^style_/, '');
  if (style === 'stepline' || style === 'step') return 'step';
  if (style === 'histogram') return 'histogram';
  if (style === 'columns') return 'columns';
  if (style === 'circles' || style === 'cross') return 'circles';
  return 'line';
}

function chartOutput(ctx: PineContext, candles: Candle[]): { drawing: ScriptDrawing; warnings: string[] } {
  const warnings: string[] = [];
  const plots: PlotOutput[] = [];
  const shapes: ShapeOutput[] = [];
  const levels: LevelOutput[] = [];
  const backgrounds: Array<{ index: number; color: string }> = [];
  const unsupported = new Set<string>();
  // PineTS keeps its own drawing objects (labels, lines, boxes ...) under __name__ keys.
  const entries = Object.entries(ctx.plots ?? {}).filter(([key]) => !/^__.*__$/.test(key));
  let unnamed = 0;

  if (entries.length > MAX_PLOTS) warnings.push(`Only the first ${MAX_PLOTS} PineTS plot series are displayed.`);
  for (const [key, raw] of entries.slice(0, MAX_PLOTS)) {
    const plot = raw as PinePlot;
    const options = plot.options ?? {};
    const rawTitle = String(plot.title ?? key);
    const data = (plot.data ?? []).slice(-candles.length);
    const style = String(options.style ?? '');
    if (style === 'hline') {
      const point = data.find((p) => typeof p.value === 'number' && Number.isFinite(p.value));
      if (point) levels.push({ price: point.value as number, color: asColor(options.color), title: /^(hline)?#?\d*$/.test(rawTitle) ? '' : rawTitle });
      continue;
    }
    if (style === 'background' || /^bgcolor/.test(key) || /^bgcolor/.test(rawTitle)) {
      data.forEach((point) => {
        const color = point.options?.color;
        if (point.value === null || point.value === undefined || point.value === false || typeof color !== 'string' || !color) return;
        const index = candles.findIndex((c) => c.time * 1000 === point.time);
        if (index >= 0) backgrounds.push({ index, color });
      });
      continue;
    }
    if (style === 'fill' || key === 'fill' || /^fill/.test(key)) { unsupported.add('fill()'); continue; }
    if (style === 'barcolor' || /^barcolor/.test(key)) { unsupported.add('barcolor()'); continue; }
    if (style === 'candle' || style === 'bar') { unsupported.add('plotcandle()/plotbar()'); continue; }
    const title = /^#?\d+$/.test(rawTitle) || /^plot_?\d*$/i.test(rawTitle) ? `Plot ${++unnamed}` : rawTitle;
    if (options.style === 'shape' || options.shape !== undefined) {
      const shape = String(options.shape ?? 'circle').replace(/^shape\./, '');
      const styleMap: Record<string, ShapeOutput['style']> = {
        triangleup: 'triangleup', triangledown: 'triangledown', arrowup: 'arrowup', arrowdown: 'arrowdown',
        circle: 'circle', cross: 'cross', square: 'square', labelup: 'label', labeldown: 'label', label: 'label',
      };
      data.forEach((point, i) => {
        if (point.value === false || point.value === null || point.value === undefined || (typeof point.value === 'number' && (!Number.isFinite(point.value) || point.value === 0))) return;
        const candle = candles[Math.max(0, candles.length - data.length + i)];
        const location = String(point.options?.location ?? options.location ?? 'abovebar').replace(/^location\./, '');
        shapes.push({
          index: Math.max(0, candles.findIndex((c) => c.time * 1000 === point.time)),
          location: location === 'belowbar' ? 'belowbar' : location === 'absolute' ? 'absolute' : 'abovebar',
          price: Number(point.value) || candle?.close || 0,
          style: styleMap[shape] ?? 'circle',
          color: asColor(point.options?.color ?? options.color),
          text: String(point.options?.text ?? options.text ?? ''),
        });
      });
      continue;
    }
    const values = Array(candles.length).fill(Number.NaN) as number[];
    const colors = Array(candles.length).fill('') as string[];
    data.forEach((point, i) => {
      const time = typeof point.time === 'number' ? point.time : undefined;
      const at = time === undefined ? candles.length - data.length + i : candles.findIndex((c) => c.time === Math.floor(time / 1000));
      if (at < 0 || at >= candles.length) return;
      const value = point.value;
      values[at] = typeof value === 'number' ? value : typeof value === 'boolean' ? Number(value) : Number.NaN;
      const color = point.options?.color;
      if (typeof color === 'string') colors[at] = color;
    });
    const color = asColor(options.color);
    plots.push({
      title, color, width: Math.max(1, Math.min(3, Number(options.linewidth) || 1)) as PlotOutput['width'],
      style: asStyle(options.style), values,
      ...(colors.some(Boolean) ? { colors: colors.map((value) => value || color) } : {}),
    });
  }
  if (unsupported.size) warnings.push(`Not drawn by the chart yet: ${[...unsupported].join(', ')}.`);
  return {
    drawing: {
      overlay: Boolean(ctx.indicator?.overlay ?? ctx.strategy?.config?.overlay ?? false),
      plots, levels, shapes, backgrounds,
    },
    warnings,
  };
}

function mapInputType(type: unknown): ScriptInput['type'] {
  switch (type) {
    case 'int': return 'int';
    case 'bool': return 'bool';
    case 'string': case 'text_area': case 'session': case 'timeframe': return 'string';
    case 'source': return 'source';
    case 'color': return 'color';
    default: return 'float';
  }
}

function mapInputs(indicator: Indicator): ScriptInput[] {
  return indicator.getInputsMeta().map((meta) => ({
    title: String(meta.title || meta.name || meta.varId || meta.id),
    type: mapInputType(meta.type),
    defaultValue: (meta.defval ?? '') as InputValue,
    ...(typeof meta.minval === 'number' ? { min: meta.minval } : {}),
    ...(typeof meta.maxval === 'number' ? { max: meta.maxval } : {}),
    ...(Array.isArray(meta.options) ? { options: meta.options.map(String) } : {}),
  }));
}

function strategySettings(ctx: PineContext, request: RunRequest): BrokerSettings {
  const config = ctx.strategy?.config ?? {};
  const requestBroker = request.broker;
  const initialCapital = requestBroker?.initialCapital ?? Number(config.initial_capital ?? ctx.strategy?.initial_capital ?? 10_000);
  const qtyType = String(config.default_qty_type ?? 'percent_of_equity');
  const commType = String(config.commission_type ?? 'percent');
  const conversion = requestBroker?.conversion ?? 'quote';
  return {
    initialCapital,
    sizing: requestBroker?.sizing ?? (qtyType.includes('fixed') ? 'fixed' : qtyType.includes('percent') ? 'percent' : 'fixed'),
    sizeValue: requestBroker?.sizeValue ?? Number(config.default_qty_value ?? 100),
    lotSize: requestBroker?.lotSize ?? 100_000,
    commissionType: requestBroker?.commissionType ?? (commType.includes('contract') ? 'unit' : commType.includes('order') ? 'order' : 'percent'),
    commission: requestBroker?.commission ?? Number(config.commission_value ?? 0),
    spread: requestBroker?.spread ?? 0,
    slippage: requestBroker?.slippage ?? Number(config.slippage ?? 0) * 10 ** -request.precision,
    leverage: requestBroker?.leverage ?? 100,
    from: requestBroker?.from ?? null,
    to: requestBroker?.to ?? null,
    pyramiding: requestBroker?.pyramiding ?? Number(config.pyramiding ?? 1),
    conversion,
    mintick: 10 ** -request.precision,
  };
}

function mapTrades(ctx: PineContext, candles: Candle[]): Trade[] {
  return (ctx.strategy?.closedtrades ?? []).filter((trade) => trade.status === undefined || trade.status === 'closed').map((trade, i) => {
    const entryTime = Number(trade.entry_time ?? 0) / 1000;
    const exitTime = Number(trade.exit_time ?? entryTime) / 1000;
    const size = Number(trade.size ?? 0);
    const pnl = Number(trade.profit ?? 0);
    return {
      id: i + 1,
      entryId: String(trade.entry_id ?? `Trade ${i + 1}`),
      side: size >= 0 ? 'long' : 'short',
      qty: Math.abs(size),
      entryTime,
      entryPrice: Number(trade.entry_price ?? 0),
      exitTime,
      exitPrice: Number(trade.exit_price ?? 0),
      pnl,
      pnlPercent: 0,
      commission: Number(trade.commission ?? 0),
      reason: 'close',
      bars: Math.max(0, Number(trade.exit_bar_index ?? 0) - Number(trade.entry_bar_index ?? 0)),
      runUp: Number(trade.max_runup ?? 0),
      drawdown: Number(trade.max_drawdown ?? 0),
    };
  });
}

function mapEquity(ctx: PineContext, candles: Candle[], initial: number, trades: Trade[]): EquityPoint[] {
  let realized = 0;
  let nextTrade = 0;
  const sorted = [...trades].sort((a, b) => a.exitTime - b.exitTime);
  return candles.map((candle) => {
    while (nextTrade < sorted.length && sorted[nextTrade].exitTime <= candle.time) realized += sorted[nextTrade++].pnl;
    return { time: candle.time, equity: initial + realized };
  });
}

function mapAlerts(ctx: PineContext, candles: Candle[]): AlertSignal[] {
  const byTitle = new Map<string, number[]>();
  for (const event of (ctx.alerts ?? []).slice(-MAX_ALERTS)) {
    const title = String(event.title ?? (event.type === 'order_fill' ? 'Strategy order fill' : 'Alert'));
    const at = typeof event.bar_index === 'number' ? event.bar_index : candles.findIndex((c) => c.time === Math.floor(Number(event.time ?? 0) / 1000));
    if (at < 0 || at >= candles.length) continue;
    const times = byTitle.get(title) ?? [];
    times.push(candles[at].time);
    byTitle.set(title, times);
  }
  return [...byTitle].map(([title, times]) => ({ title, message: title, times }));
}


/**
 * The tester's settings override what the script declares. PineTS reads them as
 * strategy properties; anything it has no equivalent for is reported, not hidden.
 */
function applyTesterSettings(indicator: Indicator, broker: RunRequest['broker'], mintick: number): string[] {
  const notes: string[] = [];
  if (!broker || indicator.getDeclarationType() !== 'strategy') return notes;
  const set = (name: string, value: unknown) => {
    try { indicator.prop[name] = value; } catch { notes.push(`The Pine engine ignored the tester setting "${name}".`); }
  };
  if (broker.initialCapital !== undefined) set('initial_capital', broker.initialCapital);
  if (broker.sizing !== undefined && broker.sizeValue !== undefined) {
    if (broker.sizing === 'fixed') { set('default_qty_type', 'fixed'); set('default_qty_value', broker.sizeValue); }
    else if (broker.sizing === 'lots') { set('default_qty_type', 'fixed'); set('default_qty_value', broker.sizeValue * (broker.lotSize ?? 100_000)); }
    else {
      set('default_qty_type', 'percent_of_equity'); set('default_qty_value', broker.sizeValue);
      if (broker.sizing === 'risk') notes.push('Risk % sizing is not available on the Pine engine, so Equity % was used with the same number.');
    }
  }
  if (broker.commissionType !== undefined) set('commission_type', broker.commissionType === 'unit' ? 'cash_per_contract' : broker.commissionType === 'order' ? 'cash_per_order' : 'percent');
  if (broker.commission !== undefined) set('commission_value', broker.commission);
  if (broker.slippage) set('slippage', Math.round(broker.slippage / mintick));
  if (broker.pyramiding !== undefined) set('pyramiding', Math.max(0, broker.pyramiding - 1));
  if (broker.leverage && broker.leverage > 0) { set('margin_long', 100 / broker.leverage); set('margin_short', 100 / broker.leverage); }
  if (broker.spread) notes.push('Spread is not applied by the Pine engine; use slippage to approximate it.');
  return notes;
}

/** Executes versioned Pine in the dedicated Worker and converts output to the app's chart contracts. */
export async function runPineScript(request: RunRequest): Promise<RunResult> {
  if (request.source.length > MAX_SOURCE) return failure(`Scripts are limited to ${MAX_SOURCE.toLocaleString('en')} characters`);
  if (!/^\s*\/\/\s*@version\s*=\s*[56]\b/m.test(request.source)) {
    return failure('Add //@version=6 as the first line. Scripts now run on the native Pine engine, which needs the version line.');
  }
  if (request.candles.length > MAX_BARS) return failure(`Scripts are limited to ${MAX_BARS.toLocaleString('en')} bars per run.`);

  const started = Date.now();
  try {
    const { from, to } = request.broker ?? {};
    const bars = to ? request.candles.filter((c) => c.time <= to) : request.candles;
    if (!bars.length) return failure('There are no bars in the chosen date range.');
    const data = bars.map((candle) => ({
      openTime: candle.time * 1000,
      closeTime: (candle.time + timeframeSeconds(request.timeframe)) * 1000,
      open: candle.open, high: candle.high, low: candle.low, close: candle.close,
      volume: Number.isFinite(candle.volume) ? candle.volume : Number.NaN,
    }));
    const market = new PineTS(data, tickerOf(request.symbol), pineTimeframe(request.timeframe), data.length || 1);
    market.setMaxLoops(DEFAULT_MAX_LOOPS);
    market.setAlertMode('all');

    const indicator = new Indicator(request.source, request.inputs);
    const settingNotes = applyTesterSettings(indicator, request.broker, 10 ** -request.precision);
    for (const input of mapInputs(indicator)) {
      const value = request.inputs[input.title];
      if (value !== undefined) {
        try { indicator.input[input.title] = value; } catch { /* duplicate/untitled Pine inputs are resolved by PineTS defaults */ }
      }
    }
    const context = await market.run(indicator) as unknown as PineContext;
    const rendered = chartOutput(context, bars);
    const inputList = mapInputs(indicator);
    const warnings = [...settingNotes, ...rendered.warnings, ...(context.warnings ?? []).map((warning) => String(warning.message ?? 'Pine runtime warning'))];
    let strategy: RunSuccess['strategy'] = null;
    if (context.strategy) {
      const settings = strategySettings(context, request);
      const trades = mapTrades(context, bars).filter((t) => !from || t.entryTime >= from).map((t, i) => ({ ...t, id: i + 1 }));
      strategy = {
        settings,
        trades,
        equity: mapEquity(context, bars, settings.initialCapital, trades),
        quote: 'USD',
      };
      warnings.push('Strategy results are calculated by PineTS. The displayed equity curve currently tracks realized closed-trade P&L; open-trade mark-to-market and some tester settings are not yet adapted.');
    }
    const logs = (context.logs ?? []).map((item) => typeof item === 'string' ? item : JSON.stringify(item));
    const success: RunSuccess = {
      ok: true,
      declaration: {
        title: String(context.indicator?.title ?? context.strategy?.config?.title ?? 'Script'),
        overlay: rendered.drawing.overlay,
        isStrategy: Boolean(context.strategy),
        ...(context.strategy?.config?.initial_capital ? { initialCapital: Number(context.strategy.config.initial_capital) } : {}),
      },
      drawing: rendered.drawing,
      inputs: inputList,
      alerts: mapAlerts(context, bars),
      logs,
      warnings,
      strategy,
      milliseconds: Date.now() - started,
    };
    return success;
  } catch (error) {
    const err = error as Error & { line?: number; column?: number; loc?: { line?: number; column?: number } };
    // PineTS reports the position inside its message ("... at 4:1").
    const where = /\bat (\d+):(\d+)\s*$/.exec(err.message ?? '');
    const line = Number(err.line ?? err.loc?.line ?? where?.[1] ?? 1);
    const column = Number(err.column ?? err.loc?.column ?? where?.[2] ?? 1);
    const message = (err.message || 'PineTS failed to run this script.').replace(/^Failed to transpile Pine Script version \d+: /, '').replace(/\s*at \d+:\d+\s*$/, '');
    return failure(message, line, column);
  }
}

export type { InputValue };
