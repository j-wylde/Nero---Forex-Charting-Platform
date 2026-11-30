import { CHART_THEMES, type ChartColors } from './theme';

export type Tone = 'dark' | 'light';

/** Candle parts the user can switch off or recolour. Unset colours follow the theme. */
export interface CandleStyle {
  body: boolean;
  border: boolean;
  wick: boolean;
  bodyUp?: string;
  bodyDown?: string;
  /** Unset borders and wicks follow the body colour. */
  borderUp?: string;
  borderDown?: string;
  wickUp?: string;
  wickDown?: string;
  /** Line, area and step styles. */
  line?: string;
}

/** Chart surface colours; unset ones follow the chart theme. */
export interface CanvasStyle {
  background?: string;
  grid?: string;
  text?: string;
  crosshair?: string;
}

export const DEFAULT_CANDLES: CandleStyle = { body: true, border: true, wick: true };

const CANDLE_COLORS = ['bodyUp', 'bodyDown', 'borderUp', 'borderDown', 'wickUp', 'wickDown', 'line'] as const;
const CANVAS_COLORS = ['background', 'grid', 'text', 'crosshair'] as const;
const HEX = /^#[0-9a-f]{6}$/i;

const colorsOf = <K extends string>(input: unknown, keys: readonly K[]) => {
  const saved = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  return Object.fromEntries(
    keys.filter((k) => typeof saved[k] === 'string' && HEX.test(saved[k] as string)).map((k) => [k, saved[k]]),
  ) as Partial<Record<K, string>>;
};

export function sanitizeCandles(input: unknown): CandleStyle {
  const saved = (input && typeof input === 'object' ? input : {}) as Partial<CandleStyle>;
  return {
    body: saved.body !== false,
    border: saved.border !== false,
    wick: saved.wick !== false,
    ...colorsOf(input, CANDLE_COLORS),
  };
}

export const sanitizeCanvas = (input: unknown): CanvasStyle => colorsOf(input, CANVAS_COLORS);

/** Perceived brightness of a #rrggbb colour, 0 to 1. */
function brightness(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
}

/** Whether text over the chart should be the dark or light set: a custom background decides. */
export const chartTone = (theme: Tone, canvas?: CanvasStyle): Tone =>
  canvas?.background ? (brightness(canvas.background) > 0.55 ? 'light' : 'dark') : theme;

/** The colours of one chart: its theme with the user's changes applied. */
export function chartColors(theme: Tone, canvas: CanvasStyle = {}, candles: CandleStyle = DEFAULT_CANDLES): ChartColors {
  const base = CHART_THEMES[chartTone(theme, canvas)];
  return {
    ...base,
    background: canvas.background ?? base.background,
    grid: canvas.grid ?? base.grid,
    text: canvas.text ?? base.text,
    up: candles.bodyUp ?? base.up,
    down: candles.bodyDown ?? base.down,
  };
}

/** Series options for candlesticks under the user's candle style. */
export function candleOptions(colors: ChartColors, style: CandleStyle = DEFAULT_CANDLES) {
  return {
    upColor: style.body ? colors.up : 'transparent',
    downColor: style.body ? colors.down : 'transparent',
    borderVisible: style.border,
    borderUpColor: style.borderUp ?? colors.up,
    borderDownColor: style.borderDown ?? colors.down,
    wickVisible: style.wick,
    wickUpColor: style.wickUp ?? colors.up,
    wickDownColor: style.wickDown ?? colors.down,
  };
}
