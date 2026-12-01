import { describe, expect, it } from 'vitest';
import { createDrawing, isDrawing } from '@/lib/drawings/model';
import { ruleFor, visibleOn } from '@/lib/drawings/visibility';
import { requireTimeframe } from '@/lib/market/timeframes';

const on = (visibility: Parameters<typeof visibleOn>[0], tf: string) => visibleOn(visibility, requireTimeframe(tf), 'candles');

describe('drawing visibility by interval', () => {
  it('shows everywhere until limited', () => {
    for (const tf of ['1s', '15m', '4h', '1D', '1W', '12M']) expect(on(undefined, tf)).toBe(true);
  });
  it('switches whole families off', () => {
    const v = { months: { on: false, min: 1, max: 12 } };
    expect(on(v, '1M')).toBe(false);
    expect(on(v, '1W')).toBe(true);
  });
  it('limits a family to a span of counts, ends included', () => {
    const v = { minutes: { on: true, min: 5, max: 15 } };
    expect(['1m', '5m', '15m', '30m', '1h'].map((tf) => on(v, tf))).toEqual([false, true, true, false, true]);
  });
  it('treats intervals past the last step as that step', () => {
    expect(on({ minutes: { on: true, min: 1, max: 59 } }, '90m')).toBe(true);
    expect(on({ minutes: { on: true, min: 1, max: 45 } }, '90m')).toBe(false);
  });
  it('has a separate switch for range charts', () => {
    const v = { ranges: false, hours: { on: false, min: 1, max: 24 } };
    expect(visibleOn(v, requireTimeframe('1h'), 'range')).toBe(false);
    expect(visibleOn({ hours: v.hours }, requireTimeframe('1h'), 'range')).toBe(true);
  });
  it('repairs incomplete or impossible saved rules', () => {
    expect(ruleFor({ hours: { on: true, min: 99, max: -4 } }, 'hours')).toEqual({ on: true, min: 24, max: 24 });
    expect(ruleFor({ days: {} as never }, 'days')).toEqual({ on: true, min: 1, max: 366 });
  });
  it('is saved with the drawing', () => {
    const drawing = { ...createDrawing('hline', [{ time: 1, price: 2 }]), visibility: { weeks: { on: false, min: 1, max: 52 } } };
    expect(isDrawing(drawing)).toBe(true);
    expect(isDrawing({ ...drawing, visibility: 'no' })).toBe(false);
  });
});
