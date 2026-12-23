import { createDrawing, factoryDefaults, type Drawing, type DrawingType } from '@/lib/drawings/model';
import type { Direction, Finding } from './types';

const COLORS: Record<Direction, string> = { bullish: '#22ab94', bearish: '#f05261', neutral: '#e0a340' };

const LABELS: Record<string, string> = {
  bos: 'BOS', choch: 'CHoCH', mss: 'MSS', demand: 'DEMAND', supply: 'SUPPLY', orderBlock: 'OB', breakerBlock: 'BB', fvg: 'FVG', ifvg: 'IFVG',
  equalHighs: 'EQH', equalLows: 'EQL', sweep: 'SWEEP', pdh: 'PDH', pdl: 'PDL', pwh: 'PWH', pwl: 'PWL', pmh: 'PMH', pml: 'PML',
  engulfing: 'Engulfing', pinbar: 'Pin bar', doji: 'Doji', insidebar: 'Inside bar', outsidebar: 'Outside bar', morningstar: 'Morning star',
  doubleTop: 'Double top', doubleBottom: 'Double bottom', tripleTop: 'Triple top', tripleBottom: 'Triple bottom', headShoulders: 'H&S',
  inverseHeadShoulders: 'Inv H&S', ascendingTriangle: 'Asc triangle', descendingTriangle: 'Desc triangle', symmetricalTriangle: 'Sym triangle',
  risingWedge: 'Rising wedge', fallingWedge: 'Falling wedge', channelUp: 'Channel up', channelDown: 'Channel down', range: 'Range',
  bullFlag: 'Bull flag', bearFlag: 'Bear flag',
  eveningstar: 'Evening star', threesoldiers: '3 soldiers', threecrows: '3 crows', tweezertop: 'Tweezer top', tweezerbottom: 'Tweezer bottom',
};

/** Short name shown on the chart and in the list. */
export function findingLabel(finding: Finding): string {
  if (finding.kind === 'premiumDiscount') return finding.direction === 'bullish' ? 'DISCOUNT' : finding.direction === 'bearish' ? 'PREMIUM' : 'EQUILIBRIUM';
  return LABELS[finding.kind] ?? finding.kind;
}

function build(type: DrawingType, points: Array<{ time: number; price: number }>, direction: Direction, label: string): Drawing {
  const defaults = factoryDefaults(type);
  defaults.style = { color: COLORS[direction], width: 1, dash: type === 'hline' ? 'dashed' : 'solid' };
  const drawing = createDrawing(type, points, defaults);
  drawing.text = label;
  return drawing;
}

/**
 * The ordinary drawings that show a finding: a labelled rectangle for a zone, a range or a
 * pattern's bars, a labelled horizontal line for a single level. They are normal chart
 * objects, so the user can move, restyle, lock or delete them. A pattern with `lines` draws one trend line per line. `newestTime` is the newest
 * bar; zones that are still alive extend to it, invalidated ones stop where they ended.
 */
export function findingToDrawings(finding: Finding, newestTime: number, barSeconds = 3600): Drawing[] {
  const { levels, direction, startTime } = finding;
  const label = findingLabel(finding);
  const has = (key: string) => Number.isFinite(levels[key]);

  if (finding.lines?.length) {
    return finding.lines.map((line, i) => build('trend', [line.from, line.to], direction, i === 0 ? label : ''));
  }
  if (has('top') && has('bottom')) {
    const end = finding.state === 'invalidated' ? finding.endTime : newestTime;
    return [build('rect', [{ time: startTime, price: levels.top }, { time: Math.max(end, startTime + barSeconds), price: levels.bottom }], direction, label)];
  }
  if (has('equilibrium') && has('high') && has('low')) {
    return [
      build('rect', [{ time: startTime, price: levels.high }, { time: Math.max(newestTime, startTime + barSeconds), price: levels.low }], direction, label),
      build('hline', [{ time: startTime, price: levels.equilibrium }], 'neutral', 'EQ'),
    ];
  }
  if (has('high') && has('low')) {
    return [build('rect', [{ time: startTime - barSeconds / 2, price: levels.high }, { time: finding.endTime + barSeconds / 2, price: levels.low }], direction, label)];
  }
  const single = has('broken') ? levels.broken : has('level') ? levels.level : null;
  if (single !== null) return [build('hline', [{ time: startTime, price: single }], direction, label)];
  return [];
}
