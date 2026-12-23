import { describe, expect, it } from 'vitest';
import { findingLabel, findingToDrawings } from '@/lib/analysis/drawings';
import { firstCloseBeyond, fitLine, priceAt, slopePerBar } from '@/lib/analysis/patterns/geometry';
import type { Finding } from '@/lib/analysis/types';
import { series } from './fixtures/analysis';

const finding = (over: Partial<Finding> = {}): Finding => ({
  id: 'pattern:doubleTop:100', model: 'pattern', kind: 'doubleTop', direction: 'bearish', startTime: 100, endTime: 900,
  levels: { neckline: 95, top: 110 }, evidence: [100, 500], reason: 'x', confidence: 'medium', confidenceWhy: 'y', state: 'fresh', ...over,
});

describe('fitLine', () => {
  it('through (0,10),(10,20),(20,30) has slope 1 per second and priceAt(15) is 25', () => {
    const line = fitLine([{ time: 0, price: 10 }, { time: 10, price: 20 }, { time: 20, price: 30 }])!;
    expect(priceAt(line, 15)).toBeCloseTo(25, 9);
    expect(line.from.time).toBe(0);
    expect(line.to.time).toBe(20);
    expect(slopePerBar(line, 1)).toBeCloseTo(1, 9);
  });
  it('returns null for one point, for two points at the same time, and for a NaN price', () => {
    expect(fitLine([{ time: 0, price: 1 }])).toBeNull();
    expect(fitLine([{ time: 5, price: 1 }, { time: 5, price: 2 }])).toBeNull();
    expect(fitLine([{ time: 0, price: 1 }, { time: 10, price: Number.NaN }])).toBeNull();
    expect(fitLine([])).toBeNull();
  });
  it('slopePerBar multiplies the per-second slope by the bar length', () => {
    const line = fitLine([{ time: 0, price: 0 }, { time: 3600, price: 3 }])!;
    expect(slopePerBar(line, 3600)).toBeCloseTo(3, 9);
    expect(slopePerBar(line, 60)).toBeCloseTo(0.05, 9);
  });
  it('priceAt is NaN for a zero-length line', () => {
    expect(priceAt({ from: { time: 5, price: 1 }, to: { time: 5, price: 1 } }, 5)).toBeNaN();
  });
});

describe('firstCloseBeyond', () => {
  const bars = series([[1, 2, 0, 1], [1, 2, 0, 1.2], [1, 3, 0, 2.5], [1, 4, 0, 3.5], [1, 5, 0, 4.5]], 0, 10);
  it('finds the first close above a rising line', () => {
    const line = fitLine([{ time: 0, price: 1 }, { time: 40, price: 3 }])!;
    expect(firstCloseBeyond(bars, 0, 'above', (t) => priceAt(line, t))).toBe(2);
  });
  it('finds the first close below a line and respects the start index', () => {
    expect(firstCloseBeyond(bars, 0, 'below', () => 1.1)).toBe(0);
    expect(firstCloseBeyond(bars, 1, 'below', () => 1.1)).toBe(-1);
  });
  it('returns -1 when no close is beyond', () => {
    expect(firstCloseBeyond(bars, 0, 'above', () => 100)).toBe(-1);
  });
});

describe('pattern drawings', () => {
  it('turns a finding with two lines into two trend drawings, labelled once', () => {
    const lines = [
      { from: { time: 100, price: 110 }, to: { time: 900, price: 110 } },
      { from: { time: 100, price: 95 }, to: { time: 900, price: 95 } },
    ];
    const drawings = findingToDrawings(finding({ lines }), 900);
    expect(drawings).toHaveLength(2);
    expect(drawings.every((d) => d.type === 'trend')).toBe(true);
    expect(drawings[0].text).toBe('Double top');
    expect(drawings[1].text).toBeFalsy();
    expect(drawings[0].points[0]).toMatchObject({ time: 100, price: 110 });
    expect(drawings[0].points[1]).toMatchObject({ time: 900, price: 110 });
  });
  it('a finding without lines still draws from its levels', () => {
    expect(findingToDrawings(finding({ levels: { top: 110, bottom: 95 } }), 900)[0].type).toBe('rect');
  });
  it('names every new kind', () => {
    const names: Record<string, string> = {
      doubleTop: 'Double top', doubleBottom: 'Double bottom', tripleTop: 'Triple top', tripleBottom: 'Triple bottom',
      headShoulders: 'H&S', inverseHeadShoulders: 'Inv H&S', ascendingTriangle: 'Asc triangle', descendingTriangle: 'Desc triangle',
      symmetricalTriangle: 'Sym triangle', risingWedge: 'Rising wedge', fallingWedge: 'Falling wedge', channelUp: 'Channel up',
      channelDown: 'Channel down', range: 'Range', bullFlag: 'Bull flag', bearFlag: 'Bear flag',
    };
    for (const [kind, label] of Object.entries(names)) expect(findingLabel(finding({ kind }))).toBe(label);
  });
});
