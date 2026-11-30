import type { Candle } from '@/lib/market/types';
import type { Series } from './math';

export type ParamValue = number | string | boolean;
export type Params = Record<string, ParamValue>;

export type InputDef =
  | { key: string; label: string; type: 'int' | 'float'; default: number; min: number; max: number }
  | { key: string; label: string; type: 'source'; default: string }
  | { key: string; label: string; type: 'bool'; default: boolean };

export interface PlotDef {
  key: string;
  label: string;
  style?: 'line' | 'histogram' | 'step' | 'dots';
  color: string;
  width?: 1 | 2 | 3;
  /** The series has internal gaps that must not be joined. */
  breaks?: boolean;
}

export interface Box {
  fromTime: number;
  /** Open ended boxes extend to the newest bar. */
  toTime: number | null;
  top: number;
  bottom: number;
  color: string;
  label?: string;
}

export interface IndicatorOutput {
  plots: Record<string, Series>;
  /** Bar offset per plot; positive draws into the future. */
  shifts?: Record<string, number>;
  boxes?: Box[];
}

export interface ComputeContext {
  /** True when the trading day rolls at 17:00 New York rather than UTC midnight. */
  forexDay: boolean;
}

export type IndicatorCategory = 'Trend' | 'Momentum' | 'Volatility' | 'Volume' | 'ICT & price action';

export interface IndicatorDef {
  id: string;
  name: string;
  short: string;
  category: IndicatorCategory;
  pane: 'overlay' | 'separate';
  inputs: InputDef[];
  plots: PlotDef[];
  /** Fixed horizontal reference lines in a separate pane. */
  levels?: number[];
  /** Shaded area between two plots. */
  fills?: Array<{ a: string; b: string; color: string }>;
  /** Overlay drawn in a band at the bottom of the price pane. */
  volumeScale?: boolean;
  description?: string;
  /**
   * Depends on real bar times, so it reads source candles and is not drawn on
   * chart types that replace the time axis (Renko, Kagi and similar).
   */
  timeBased?: boolean;
  compute(candles: Candle[], params: Params, context: ComputeContext): IndicatorOutput;
}

/** A configured indicator on a chart. Several may share one definition. */
export interface IndicatorInstance {
  uid: string;
  type: string;
  params: Params;
  styles: Record<string, { color?: string; width?: 1 | 2 | 3; visible?: boolean }>;
  hidden: boolean;
}
