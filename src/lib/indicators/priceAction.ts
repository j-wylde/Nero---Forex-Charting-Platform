import { zonedParts } from '@/lib/market/sessions';
import type { Candle } from '@/lib/market/types';
import * as m from './math';
import type { Box, IndicatorDef } from './types';

/** New York offset from UTC in seconds, cached per UTC hour. */
const offsets = new Map<number, number>();
export function newYorkOffset(time: number): number {
  const hour = Math.floor(time / 3600);
  let offset = offsets.get(hour);
  if (offset === undefined) {
    const ny = zonedParts(hour * 3600, 'America/New_York');
    let minutes = ny.minutes - ((hour % 24) * 60);
    if (minutes > 720) minutes -= 1440;
    if (minutes < -720) minutes += 1440;
    offset = minutes * 60;
    if (offsets.size > 100_000) offsets.clear();
    offsets.set(hour, offset);
  }
  return offset;
}

export type Period = 'day' | 'week' | 'month';

/** Identifies the trading period containing a bar. */
export function periodKey(time: number, period: Period, forexDay: boolean): number {
  // Adding seven hours to New York time moves the 17:00 roll to midnight.
  const local = forexDay ? time + newYorkOffset(time) + 7 * 3600 : time;
  const day = Math.floor(local / 86400);
  if (period === 'day') return day;
  if (period === 'week') return Math.floor((day + 3) / 7);
  const date = new Date(local * 1000);
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
}

/**
 * Previous period high and low, plus the current period open. Only completed
 * periods feed the high and low, so there is no look-ahead.
 */
export function periodLevels(candles: Candle[], period: Period, forexDay: boolean) {
  const high = m.empty(candles.length);
  const low = m.empty(candles.length);
  const open = m.empty(candles.length);
  let key = Number.NaN;
  let current = { high: -Infinity, low: Infinity, open: Number.NaN };
  let previous: { high: number; low: number } | null = null;
  let seenBoundary = false;
  for (let i = 0; i < candles.length; i += 1) {
    const c = candles[i];
    const next = periodKey(c.time, period, forexDay);
    if (next !== key) {
      if (!Number.isNaN(key)) {
        // The first loaded period is probably partial, so it is never reported.
        if (seenBoundary) previous = { high: current.high, low: current.low };
        seenBoundary = true;
      }
      key = next;
      current = { high: -Infinity, low: Infinity, open: c.open };
    }
    current.high = Math.max(current.high, c.high);
    current.low = Math.min(current.low, c.low);
    if (seenBoundary) open[i] = current.open;
    if (previous) {
      high[i] = previous.high;
      low[i] = previous.low;
    }
  }
  return { high, low, open };
}

/** Three-candle gaps. A box closes once price trades fully through the gap. */
export function fairValueGaps(candles: Candle[], maxBoxes: number, showFilled: boolean): Box[] {
  const boxes: Box[] = [];
  for (let i = 2; i < candles.length; i += 1) {
    const first = candles[i - 2];
    const third = candles[i];
    const bull = third.low > first.high;
    const bear = third.high < first.low;
    if (!bull && !bear) continue;
    const top = bull ? third.low : first.low;
    const bottom = bull ? first.high : third.high;
    let filled: number | null = null;
    for (let j = i + 1; j < candles.length; j += 1) {
      if (bull ? candles[j].low <= bottom : candles[j].high >= top) {
        filled = candles[j].time;
        break;
      }
    }
    if (filled !== null && !showFilled) continue;
    boxes.push({
      fromTime: candles[i - 1].time,
      toTime: filled,
      top,
      bottom,
      color: bull ? 'rgba(34,171,148,0.20)' : 'rgba(240,82,97,0.20)',
      label: 'FVG',
    });
  }
  return boxes.slice(-maxBoxes);
}

export const KILL_ZONES = [
  { key: 'asia', label: 'Asia', from: 20 * 60, to: 24 * 60, color: 'rgba(164,114,240,0.13)' },
  { key: 'london', label: 'London', from: 2 * 60, to: 5 * 60, color: 'rgba(76,141,255,0.13)' },
  { key: 'newyork', label: 'New York', from: 7 * 60, to: 10 * 60, color: 'rgba(245,159,45,0.13)' },
];

/** High-low boxes for the session windows, in New York time. */
export function sessionBoxes(candles: Candle[], enabled: Set<string>, maxBoxes: number): Box[] {
  // Windows are hours long, so bars of four hours or more cannot resolve them.
  if (candles.length > 1 && candles[candles.length - 1].time - candles[candles.length - 2].time > 3600) return [];
  const boxes: Box[] = [];
  const active = new Map<string, { box: Box; day: number }>();
  for (const c of candles) {
    const local = c.time + newYorkOffset(c.time);
    const day = Math.floor(local / 86400);
    const minute = Math.floor((local - day * 86400) / 60);
    for (const zone of KILL_ZONES) {
      if (!enabled.has(zone.key) || minute < zone.from || minute >= zone.to) continue;
      const hit = active.get(zone.key);
      if (hit && hit.day === day) {
        hit.box.top = Math.max(hit.box.top, c.high);
        hit.box.bottom = Math.min(hit.box.bottom, c.low);
        hit.box.toTime = c.time;
      } else {
        const box: Box = { fromTime: c.time, toTime: c.time, top: c.high, bottom: c.low, color: zone.color, label: zone.label };
        boxes.push(box);
        active.set(zone.key, { box, day });
      }
    }
  }
  return boxes.slice(-maxBoxes);
}

export const PRICE_ACTION_INDICATORS: IndicatorDef[] = [
  {
    id: 'vwap', short: 'VWAP', name: 'VWAP (daily)', category: 'Volume', pane: 'overlay',
    inputs: [], plots: [{ key: 'vwap', label: 'VWAP', color: '#4c8dff', width: 2 }],
    description: 'Resets each trading day. On forex it weights by tick volume.',
    compute: (candles, _p, context) => {
      let key = Number.NaN;
      let pv = 0;
      let volume = 0;
      return {
        plots: {
          vwap: candles.map((c) => {
            const next = periodKey(c.time, 'day', context.forexDay);
            if (next !== key) {
              key = next;
              pv = volume = 0;
            }
            pv += ((c.high + c.low + c.close) / 3) * c.volume;
            volume += c.volume;
            return volume ? pv / volume : Number.NaN;
          }),
        },
      };
    },
  },
  ...(['day', 'week', 'month'] as const).map((period): IndicatorDef => {
    const short = { day: 'PDH/PDL', week: 'PWH/PWL', month: 'PMH/PML' }[period];
    const word = { day: 'Day', week: 'Week', month: 'Month' }[period];
    return {
      id: `levels-${period}`, short, name: `Previous ${word} High, Low & ${word === 'Day' ? 'Daily' : `${word}ly`} Open`,
      category: 'ICT & price action', pane: 'overlay', inputs: [],
      plots: [
        { key: 'high', label: `Prev ${word.toLowerCase()} high`, color: '#22ab94', style: 'step' },
        { key: 'low', label: `Prev ${word.toLowerCase()} low`, color: '#f05261', style: 'step' },
        { key: 'open', label: `${word} open`, color: '#e8c547', style: 'step' },
      ],
      description: 'Needs enough loaded history to contain a complete previous period.',
      compute: (candles, _p, context) => ({ plots: periodLevels(candles, period, context.forexDay) }),
    };
  }),
  {
    id: 'fvg', short: 'FVG', name: 'Fair Value Gaps', category: 'ICT & price action', pane: 'overlay',
    inputs: [
      { key: 'max', label: 'Maximum gaps', type: 'int', default: 30, min: 1, max: 200 },
      { key: 'filled', label: 'Show filled gaps', type: 'bool', default: false },
    ],
    plots: [],
    description: 'A gap on the newest, unclosed bar can disappear before the bar closes.',
    compute: (candles, p) => ({ plots: {}, boxes: fairValueGaps(candles, Number(p.max), Boolean(p.filled)) }),
  },
  {
    id: 'killzones', short: 'Kill Zones', name: 'Sessions & Kill Zones', category: 'ICT & price action', pane: 'overlay',
    inputs: [
      { key: 'asia', label: 'Asia 20:00–00:00 NY', type: 'bool', default: true },
      { key: 'london', label: 'London 02:00–05:00 NY', type: 'bool', default: true },
      { key: 'newyork', label: 'New York 07:00–10:00 NY', type: 'bool', default: true },
      { key: 'max', label: 'Maximum boxes', type: 'int', default: 60, min: 3, max: 300 },
    ],
    plots: [],
    description: 'Shown on 1 hour charts and below.',
    compute: (candles, p) => ({
      plots: {},
      boxes: sessionBoxes(candles, new Set(KILL_ZONES.filter((z) => p[z.key]).map((z) => z.key)), Number(p.max)),
    }),
  },
];
