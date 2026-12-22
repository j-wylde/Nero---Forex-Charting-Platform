import { describe, expect, it } from 'vitest';
import { analyse } from '@/lib/analysis/engine';
import { findingLabel, findingToDrawings } from '@/lib/analysis/drawings';
import { DEFAULT_SETTINGS, type Finding } from '@/lib/analysis/types';
import { isDrawing, supportsText } from '@/lib/drawings/model';
import { randomWalk } from './fixtures/analysis';

const H = 3600;
const make = (over: Partial<Finding>): Finding => ({
  id: 'x', model: 'sd', kind: 'demand', direction: 'bullish', startTime: 10 * H, endTime: 40 * H, levels: { top: 10.25, bottom: 9.9 },
  evidence: [10 * H], reason: 'r', confidence: 'medium', confidenceWhy: 'w', state: 'fresh', ...over,
});
const NEWEST = 100 * H;

describe('findingToDrawings', () => {
  it('a demand zone becomes a labelled rect from its start to the newest bar', () => {
    expect(supportsText('rect') && supportsText('hline')).toBe(true);
    const drawings = findingToDrawings(make({}), NEWEST);
    expect(drawings).toHaveLength(1);
    expect(drawings[0]).toMatchObject({ type: 'rect', text: 'DEMAND', locked: false, hidden: false });
    expect(drawings[0].points).toEqual([{ time: 10 * H, price: 10.25 }, { time: NEWEST, price: 9.9 }]);
    expect(drawings[0].style.color).toBe('#22ab94');
    expect(drawings[0].options?.fill).toBe(true);
  });

  it('an invalidated zone stops at its own endTime', () => {
    const [rect] = findingToDrawings(make({ state: 'invalidated', endTime: 40 * H }), NEWEST);
    expect(rect.points[1].time).toBe(40 * H);
  });

  it('a zone that starts on the newest bar still has a width', () => {
    const [rect] = findingToDrawings(make({ startTime: NEWEST, endTime: NEWEST }), NEWEST);
    expect(rect.points[1].time).toBeGreaterThan(rect.points[0].time);
  });

  it('a bos becomes an hline at the broken price, coloured by direction', () => {
    const drawings = findingToDrawings(make({ model: 'structure', kind: 'bos', direction: 'bearish', levels: { broken: 12 } }), NEWEST);
    expect(drawings).toHaveLength(1);
    expect(drawings[0]).toMatchObject({ type: 'hline', text: 'BOS' });
    expect(drawings[0].points[0].price).toBe(12);
    expect(drawings[0].style.color).toBe('#f05261');
  });

  it('premium and discount draw the swing range and an equilibrium line', () => {
    const drawings = findingToDrawings(make({ model: 'smc', kind: 'premiumDiscount', direction: 'bullish', levels: { high: 14, low: 10, equilibrium: 12, close: 11 } }), NEWEST);
    expect(drawings.map((d) => d.type)).toEqual(['rect', 'hline']);
    expect(drawings[0].points.map((p) => p.price)).toEqual([14, 10]);
    expect(drawings[1].points[0].price).toBe(12);
    expect(findingLabel(make({ kind: 'premiumDiscount', direction: 'bullish' }))).toBe('DISCOUNT');
    expect(findingLabel(make({ kind: 'premiumDiscount', direction: 'bearish' }))).toBe('PREMIUM');
  });

  it('a single-bar candle pattern is boxed around its bar', () => {
    const [box] = findingToDrawings(make({ model: 'candle', kind: 'pinbar', startTime: 20 * H, endTime: 20 * H, levels: { high: 10.2, low: 7 } }), NEWEST);
    expect(box.type).toBe('rect');
    expect(box.points).toEqual([{ time: 20 * H - H / 2, price: 10.2 }, { time: 20 * H + H / 2, price: 7 }]);
    expect(box.text).toBe('Pin bar');
  });

  it('gives no drawings for a finding with no drawable level', () => {
    expect(findingToDrawings(make({ levels: {} }), NEWEST)).toEqual([]);
  });

  it('every real finding on a seeded series yields valid drawings', () => {
    const { findings } = analyse({ candles: randomWalk(300), timeframeSeconds: H, forexDay: false }, DEFAULT_SETTINGS);
    expect(findings.length).toBeGreaterThan(20);
    const newest = 299 * H;
    for (const f of findings) {
      const drawings = findingToDrawings(f, newest);
      expect(drawings.length).toBeGreaterThan(0);
      for (const d of drawings) expect(isDrawing(d)).toBe(true);
    }
  });
});
