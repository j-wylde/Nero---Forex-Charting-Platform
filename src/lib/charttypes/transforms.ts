import type { Candle } from '@/lib/market/types';

export type ChartType =
  | 'candles' | 'hollow' | 'bars' | 'line' | 'area' | 'baseline'
  | 'heikin' | 'renko' | 'linebreak' | 'range' | 'kagi' | 'pnf';

export const CHART_TYPES: ReadonlyArray<{ id: ChartType; label: string; note?: string }> = [
  { id: 'candles', label: 'Candles' },
  { id: 'hollow', label: 'Hollow candles' },
  { id: 'bars', label: 'Bars' },
  { id: 'line', label: 'Line' },
  { id: 'area', label: 'Area' },
  { id: 'baseline', label: 'Baseline' },
  { id: 'heikin', label: 'Heikin Ashi', note: 'Averaged prices, not traded prices' },
  { id: 'renko', label: 'Renko', note: 'Built from bar closes' },
  { id: 'linebreak', label: 'Line break', note: 'Three-line break on closes' },
  { id: 'range', label: 'Range', note: 'Estimated from OHLC; no tick data' },
  { id: 'kagi', label: 'Kagi', note: 'Built from bar closes' },
  { id: 'pnf', label: 'Point & figure', note: 'Close method, 3-box reversal' },
];

/** Chart types whose bars do not correspond one-to-one with time bars. */
export const isSynthetic = (type: ChartType) =>
  type === 'renko' || type === 'linebreak' || type === 'range' || type === 'kagi' || type === 'pnf';

export function heikinAshiBar(candle: Candle, previous: Candle | undefined): Candle {
  const close = (candle.open + candle.high + candle.low + candle.close) / 4;
  const open = previous ? (previous.open + previous.close) / 2 : (candle.open + candle.close) / 2;
  return {
    time: candle.time,
    open,
    high: Math.max(candle.high, open, close),
    low: Math.min(candle.low, open, close),
    close,
    volume: candle.volume,
  };
}

export function heikinAshi(candles: Candle[]): Candle[] {
  const out: Candle[] = [];
  for (const candle of candles) out.push(heikinAshiBar(candle, out[out.length - 1]));
  return out;
}

/** A 1-2-5 step near the 14-bar average true range. */
export function autoBoxSize(candles: Candle[]): number {
  if (!candles.length) return 1;
  const start = Math.max(1, candles.length - 200);
  let sum = 0;
  let count = 0;
  for (let i = start; i < candles.length; i += 1) {
    const c = candles[i];
    const prev = candles[i - 1].close;
    sum += Math.max(c.high - c.low, Math.abs(c.high - prev), Math.abs(c.low - prev));
    count += 1;
  }
  const atr = count && sum ? sum / count : candles[candles.length - 1].close * 0.001;
  const magnitude = 10 ** Math.floor(Math.log10(atr));
  const step = [1, 2, 5, 10].find((s) => s * magnitude >= atr) ?? 10;
  return step * magnitude;
}

/** Synthetic bars need strictly increasing times for the time axis. */
function uniqueTime(time: number, out: ReadonlyArray<{ time: number }>): number {
  const last = out[out.length - 1];
  return last && time <= last.time ? last.time + 1 : time;
}

const MAX_SYNTHETIC = 20_000;

/** Traditional Renko: continuation needs one box, reversal needs two. */
export function renko(candles: Candle[], box: number): Candle[] {
  if (!candles.length || !(box > 0)) return [];
  const out: Candle[] = [];
  // Work in whole boxes so floating point error cannot accumulate.
  const eps = 1e-9;
  let top = Math.floor(candles[0].close / box + eps);
  let bottom = top;
  let volume = 0;
  const emit = (time: number, from: number, to: number) => {
    const open = from * box;
    const close = to * box;
    out.push({ time: uniqueTime(time, out), open, close, high: Math.max(open, close), low: Math.min(open, close), volume });
    volume = 0;
  };
  for (const candle of candles) {
    volume += candle.volume;
    const units = candle.close / box;
    while (units >= top + 1 - eps && out.length < MAX_SYNTHETIC) {
      emit(candle.time, top, top + 1);
      bottom = top;
      top += 1;
    }
    while (units <= bottom - 1 + eps && out.length < MAX_SYNTHETIC) {
      emit(candle.time, bottom, bottom - 1);
      top = bottom;
      bottom -= 1;
    }
  }
  return out;
}

/** N-line break: a reversal must clear the extreme of the last N lines. */
export function lineBreak(candles: Candle[], lines = 3): Candle[] {
  if (!candles.length) return [];
  const out: Candle[] = [];
  const first = candles[0].close;
  let volume = 0;
  const emit = (time: number, open: number, close: number) => {
    out.push({ time: uniqueTime(time, out), open, close, high: Math.max(open, close), low: Math.min(open, close), volume });
    volume = 0;
  };
  for (const candle of candles) {
    volume += candle.volume;
    const price = candle.close;
    if (!out.length) {
      if (price !== first) emit(candle.time, first, price);
      continue;
    }
    const recent = out.slice(-lines);
    const high = Math.max(...recent.map((l) => l.high));
    const low = Math.min(...recent.map((l) => l.low));
    const last = out[out.length - 1];
    const rising = last.close > last.open;
    if (price > high) emit(candle.time, rising ? last.close : last.open, price);
    else if (price < low) emit(candle.time, rising ? last.open : last.close, price);
  }
  return out;
}

/**
 * Range bars, each spanning exactly `range` except the forming one. Without
 * tick data the path inside a source bar is assumed to be
 * open → low → high → close for rising bars and the mirror for falling bars.
 */
export function rangeBars(candles: Candle[], range: number): Candle[] {
  if (!candles.length || !(range > 0)) return [];
  const out: Candle[] = [];
  const o = candles[0].open;
  let bar: Candle = { time: candles[0].time, open: o, high: o, low: o, close: o, volume: 0 };
  const eps = range * 1e-9;
  for (const candle of candles) {
    const path =
      candle.close >= candle.open
        ? [candle.open, candle.low, candle.high, candle.close]
        : [candle.open, candle.high, candle.low, candle.close];
    bar.volume += candle.volume;
    for (const price of path) {
      while (out.length < MAX_SYNTHETIC) {
        const up = bar.low + range;
        const down = bar.high - range;
        if (price > up + eps) {
          bar.high = bar.close = up;
        } else if (price < down - eps) {
          bar.low = bar.close = down;
        } else break;
        const edge = bar.close;
        out.push({ ...bar, time: uniqueTime(bar.time, out) });
        bar = { time: candle.time, open: edge, high: edge, low: edge, close: edge, volume: 0 };
      }
      bar.high = Math.max(bar.high, price);
      bar.low = Math.min(bar.low, price);
      bar.close = price;
    }
  }
  out.push({ ...bar, time: uniqueTime(bar.time, out) });
  return out;
}

export interface KagiColumn extends Candle {
  /** Vertical pieces of the column; `thick` marks a yang (bullish) line. */
  segments: Array<{ from: number; to: number; thick: boolean }>;
}

/**
 * Kagi lines on closes. The line turns yang (thick) when it rises above the
 * previous shoulder and yin (thin) when it falls below the previous waist.
 */
export function kagi(candles: Candle[], reversal: number): KagiColumn[] {
  if (!candles.length || !(reversal > 0)) return [];
  interface Swing { time: number; start: number; end: number; volume: number }
  const swings: Swing[] = [];
  const base = candles[0].close;
  let current: Swing = { time: candles[0].time, start: base, end: base, volume: 0 };
  for (const candle of candles) {
    const price = candle.close;
    current.volume += candle.volume;
    const direction = Math.sign(current.end - current.start);
    if (direction === 0) {
      if (Math.abs(price - current.start) >= reversal) current.end = price;
    } else if ((price - current.end) * direction > 0) {
      current.end = price;
    } else if ((current.end - price) * direction >= reversal) {
      swings.push(current);
      current = { time: candle.time, start: current.end, end: price, volume: 0 };
    }
  }
  swings.push(current);

  const out: KagiColumn[] = [];
  let thick = swings[0].end >= swings[0].start;
  let shoulder = Infinity;
  let waist = -Infinity;
  for (const swing of swings) {
    const rising = swing.end >= swing.start;
    const threshold = rising ? shoulder : waist;
    const crosses = rising ? !thick && swing.end > threshold : thick && swing.end < threshold;
    const segments: KagiColumn['segments'] = [];
    if (crosses) {
      segments.push({ from: swing.start, to: threshold, thick });
      thick = rising;
      segments.push({ from: threshold, to: swing.end, thick });
    } else {
      segments.push({ from: swing.start, to: swing.end, thick });
    }
    if (rising) shoulder = swing.end;
    else waist = swing.end;
    out.push({
      time: uniqueTime(swing.time, out),
      open: swing.start,
      close: swing.end,
      high: Math.max(swing.start, swing.end),
      low: Math.min(swing.start, swing.end),
      volume: swing.volume,
      segments,
    });
  }
  return out;
}

export interface PnfColumn extends Candle {
  kind: 'X' | 'O';
  box: number;
}

/** Point & figure using closes. Each column spans its filled boxes. */
export function pointAndFigure(candles: Candle[], box: number, reversal = 3): PnfColumn[] {
  if (!candles.length || !(box > 0)) return [];
  const out: PnfColumn[] = [];
  const eps = 1e-9;
  const floor = (p: number) => Math.floor(p / box + eps);
  const ceil = (p: number) => Math.ceil(p / box - eps);
  const start = floor(candles[0].close);
  // Box indices: an X column fills up to `top`, an O column down to `bottom`.
  let column: { kind: 'X' | 'O' | null; top: number; bottom: number; time: number; volume: number } = {
    kind: null, top: start, bottom: start, time: candles[0].time, volume: 0,
  };
  const push = () => {
    if (!column.kind) return;
    const low = column.bottom * box;
    const high = column.top * box;
    out.push({
      time: uniqueTime(column.time, out), kind: column.kind, box, low, high,
      open: column.kind === 'X' ? low : high, close: column.kind === 'X' ? high : low,
      volume: column.volume,
    });
  };
  for (const candle of candles) {
    const price = candle.close;
    column.volume += candle.volume;
    if (column.kind === null) {
      if (floor(price) >= start + 1) column = { ...column, kind: 'X', top: floor(price) };
      else if (ceil(price) <= start - 1) column = { ...column, kind: 'O', bottom: ceil(price) };
    } else if (column.kind === 'X') {
      if (floor(price) > column.top) column.top = floor(price);
      else if (ceil(price) <= column.top - reversal) {
        push();
        column = { kind: 'O', top: column.top - 1, bottom: ceil(price), time: candle.time, volume: 0 };
      }
    } else if (ceil(price) < column.bottom) column.bottom = ceil(price);
    else if (floor(price) >= column.bottom + reversal) {
      push();
      column = { kind: 'X', bottom: column.bottom + 1, top: floor(price), time: candle.time, volume: 0 };
    }
  }
  push();
  return out;
}

export function transformCandles(type: ChartType, candles: Candle[], boxSize: number): Candle[] {
  const box = boxSize > 0 ? boxSize : autoBoxSize(candles);
  switch (type) {
    case 'heikin': return heikinAshi(candles);
    case 'renko': return renko(candles, box);
    case 'linebreak': return lineBreak(candles);
    case 'range': return rangeBars(candles, box);
    case 'kagi': return kagi(candles, box);
    case 'pnf': return pointAndFigure(candles, box);
    default: return candles;
  }
}
