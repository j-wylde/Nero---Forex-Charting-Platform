/** What a script run draws. Plain data, so it can cross a worker boundary. */
export type PlotStyle = 'line' | 'step' | 'histogram' | 'columns' | 'circles';

export interface PlotOutput {
  title: string;
  color: string;
  width: 1 | 2 | 3;
  style: PlotStyle;
  /** One value per bar; NaN leaves a gap. */
  values: number[];
  /** Per-bar colours, present only when the script varies them. */
  colors?: string[];
}

export interface LevelOutput {
  price: number;
  color: string;
  title: string;
}

export type ShapeStyle = 'triangleup' | 'triangledown' | 'arrowup' | 'arrowdown' | 'circle' | 'cross' | 'square' | 'label';

export interface ShapeOutput {
  index: number;
  location: 'abovebar' | 'belowbar' | 'absolute';
  /** Used when `location` is absolute. */
  price: number;
  style: ShapeStyle;
  color: string;
  text: string;
}

export interface ScriptDrawing {
  overlay: boolean;
  plots: PlotOutput[];
  levels: LevelOutput[];
  shapes: ShapeOutput[];
  /** Bar index and colour of each shaded bar. */
  backgrounds: Array<{ index: number; color: string }>;
}

/** A script's drawing placed on a chart. */
export interface ScriptRender extends ScriptDrawing {
  uid: string;
  /** Bar open times the per-bar values belong to. */
  times: number[];
}

/**
 * How many of a drawing's bars fall at or before `last`. A chart can move back in
 * time (bar replay) before its scripts have recalculated, and must not draw the rest.
 */
export function barsThrough(times: number[], last: number): number {
  let low = 0;
  let high = times.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (times[mid] <= last) low = mid + 1;
    else high = mid;
  }
  return low;
}
