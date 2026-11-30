import { tickerOf } from '@/lib/market/symbols';
import type { Timeframe } from '@/lib/market/timeframes';
import type { Candle } from '@/lib/market/types';
import { instrumentFor } from './instrument';
import { Broker, type BrokerSettings, type EquityPoint, type Trade } from './lang/broker';
import { ScriptError } from './lang/errors';
import { Interpreter, type Declaration, type Limits, type ScriptInput } from './lang/interpreter';
import { parse } from './lang/parser';
import { MAX_SOURCE, type InputValue } from './model';
import type { ScriptDrawing } from './output';

export interface RunRequest {
  source: string;
  candles: Candle[];
  symbol: string;
  timeframe: Timeframe;
  /** Decimal places of the market's price. */
  precision: number;
  forexDay: boolean;
  inputs: Record<string, InputValue>;
  /** Tester settings; these override what the script declares. */
  broker?: Partial<BrokerSettings>;
  limits?: Partial<Limits>;
}

export interface AlertSignal {
  title: string;
  message: string;
  /** Open times of the bars on which the condition held. */
  times: number[];
}

export interface StrategyResult {
  settings: BrokerSettings;
  trades: Trade[];
  equity: EquityPoint[];
  quote: string;
}

export interface RunSuccess {
  ok: true;
  declaration: Declaration;
  drawing: ScriptDrawing;
  inputs: ScriptInput[];
  alerts: AlertSignal[];
  logs: string[];
  warnings: string[];
  strategy: StrategyResult | null;
  milliseconds: number;
}

export interface RunFailure {
  ok: false;
  error: { message: string; line: number; column: number };
}

export type RunResult = RunSuccess | RunFailure;

/** Recent bars on which an alert condition is reported. */
const ALERT_HISTORY = 500;

const failure = (message: string, line = 1, column = 1): RunFailure => ({ ok: false, error: { message, line, column } });

/** Settings a `strategy()` declaration asks for. */
function declared(d: Declaration): Partial<BrokerSettings> {
  const out: Partial<BrokerSettings> = {};
  const positive = (v: number | undefined): v is number => v !== undefined && Number.isFinite(v) && v > 0;
  if (positive(d.initialCapital)) out.initialCapital = d.initialCapital;
  if (positive(d.pyramiding)) out.pyramiding = Math.min(100, Math.floor(d.pyramiding));
  if (d.defaultQtyType === 'fixed') [out.sizing, out.sizeValue] = ['fixed', 1];
  if (d.defaultQtyType === 'percent_of_equity') [out.sizing, out.sizeValue] = ['percent', 100];
  if (positive(d.defaultQtyValue)) out.sizeValue = d.defaultQtyValue;
  if (d.commissionType === 'percent' || d.commissionType === 'unit' || d.commissionType === 'order') out.commissionType = d.commissionType;
  if (positive(d.commissionValue)) out.commission = d.commissionValue;
  return out;
}

/** Runs a script over a set of bars. Pure: the same request gives the same result. */
export function runScript(request: RunRequest): RunResult {
  const started = Date.now();
  if (request.source.length > MAX_SOURCE) return failure(`Scripts are limited to ${MAX_SOURCE.toLocaleString('en')} characters`);
  try {
    const program = parse(request.source);
    const instrument = instrumentFor(request.symbol);
    const mintick = 10 ** -request.precision;
    const base: Partial<BrokerSettings> = { mintick, conversion: instrument.conversion, lotSize: instrument.lotSize };
    const broker = new Broker({ ...base, ...request.broker });
    const interpreter = new Interpreter(program, request.candles, {
      symbol: tickerOf(request.symbol),
      timeframe: request.timeframe,
      mintick,
      forexDay: request.forexDay,
      inputs: request.inputs,
      broker,
      limits: request.limits,
      onDeclare: (declaration) => {
        broker.settings = { ...broker.settings, ...declared(declaration), ...request.broker };
      },
    });
    interpreter.run();

    const { declaration } = interpreter;
    const warnings = [...broker.warnings];
    if (declaration.isStrategy && instrument.conversion === 'none') {
      warnings.unshift(`${tickerOf(request.symbol)} is priced in ${instrument.quote}. Profit and capital are shown in ${instrument.quote}, with no currency conversion.`);
    }
    const first = Math.max(0, request.candles.length - ALERT_HISTORY);
    return {
      ok: true,
      declaration,
      drawing: {
        overlay: declaration.overlay,
        plots: [...interpreter.plots.values()].map(({ baseColor: _, ...plot }) => plot),
        levels: [...interpreter.levels.values()],
        shapes: interpreter.shapes,
        backgrounds: interpreter.backgrounds,
      },
      inputs: [...interpreter.inputs.values()],
      alerts: [...interpreter.alerts.values()].map((a) => ({
        title: a.title,
        message: a.message,
        times: request.candles.slice(first).flatMap((c, k) => (a.triggered[first + k] ? [c.time] : [])),
      })),
      logs: interpreter.logs,
      warnings,
      strategy: declaration.isStrategy
        ? { settings: broker.settings, trades: broker.trades, equity: broker.equity, quote: instrument.conversion === 'none' ? instrument.quote : 'USD' }
        : null,
      milliseconds: Date.now() - started,
    };
  } catch (error) {
    if (error instanceof ScriptError) return failure(error.message, error.line, error.column);
    if (error instanceof RangeError) return failure('The script ran out of stack or memory');
    return failure(`The script engine failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}
