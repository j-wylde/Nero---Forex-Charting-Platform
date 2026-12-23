import type { Candle } from '@/lib/market/types';

export type FindingModel = 'structure' | 'candle' | 'sd' | 'smc' | 'ict' | 'btmm' | 'pattern';
export type Direction = 'bullish' | 'bearish' | 'neutral';
export type FindingState = 'fresh' | 'tested' | 'mitigated' | 'invalidated';
export type Confidence = 'low' | 'medium' | 'high';

/** A straight line on the chart, between two time and price anchors. */
export interface PatternLine {
  from: { time: number; price: number };
  to: { time: number; price: number };
}

/** One thing the rules found on the chart, with the bars and prices that caused it. */
export interface Finding {
  /** Stable across runs: `model:kind:startTime`. */
  id: string;
  model: FindingModel;
  kind: string;
  direction: Direction;
  /** Bar times in seconds. */
  startTime: number;
  endTime: number;
  /** Named prices, e.g. `top`, `bottom`, `broken`. */
  levels: Record<string, number>;
  /** Times of the bars the rule used. */
  evidence: number[];
  /** One plain sentence saying which rule fired. */
  reason: string;
  confidence: Confidence;
  /** The rule that set the confidence. */
  confidenceWhy: string;
  state: FindingState;
  /** Lines a chart pattern is made of (neckline, boundaries, pole). Drawn only on request. */
  lines?: PatternLine[];
}

export interface AnalysisInput {
  /** Closed bars only, oldest first. */
  candles: Candle[];
  timeframeSeconds: number;
  /** The trading day rolls at 17:00 New York rather than UTC midnight. */
  forexDay: boolean;
  /** Bars of a higher timeframe, closed only, when the caller has them. */
  higher?: Candle[];
}

export interface Settings {
  models: Record<FindingModel, boolean>;
  /** Bars each side that make a swing point. */
  swingStrength: number;
  /** Run again when a bar closes. */
  autoRun: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  models: { structure: true, candle: true, sd: true, smc: true, ict: true, btmm: true, pattern: true },
  swingStrength: 3,
  autoRun: true,
};

export interface Analysis {
  bias: Direction;
  /** Each contributor to the bias, in words. */
  biasWhy: string[];
  findings: Finding[];
  notes: string[];
}

/** A rule set. `structure` holds the market-structure findings, which other modules build on. */
export type AnalysisModule = (input: AnalysisInput, settings: Settings, structure: Finding[]) => Finding[];
