import { describe, expect, it } from 'vitest';
import { analyse, MIN_BARS, MODULES, tidyNumbers } from '@/lib/analysis/engine';
import { DEFAULT_SETTINGS, type AnalysisInput, type Finding } from '@/lib/analysis/types';
import { randomWalk, series } from './fixtures/analysis';

type Bar = [number, number, number, number];
const settings = { ...DEFAULT_SETTINGS, swingStrength: 1 };
const input = (candles: ReturnType<typeof series>, higher?: ReturnType<typeof series>): AnalysisInput => ({ candles, timeframeSeconds: 3600, forexDay: false, higher });
const FILL: Bar[] = Array.from({ length: 30 }, () => [10, 10.5, 9.5, 10]);
const RISE: Bar[] = [[10, 11, 9, 10], [10, 13, 10, 12], [12, 12, 10, 11], [11, 12.5, 10.5, 12], [12, 14, 12.2, 13.8]];
const mirror = (bars: Bar[]): Bar[] => bars.map(([o, h, l, c]) => [20 - o, 20 - l, 20 - h, 20 - c]);

describe('analyse', () => {
  it('returns a neutral analysis with a note, and does not throw, with fewer than 30 bars', () => {
    for (const count of [0, 1, 2, MIN_BARS - 1]) {
      const result = analyse(input(randomWalk(count)), DEFAULT_SETTINGS);
      expect(result).toEqual({ bias: 'neutral', biasWhy: [], findings: [], notes: ['Not enough bars to analyse (need 30).'] });
    }
  });

  it('skips a disabled model', () => {
    const candles = randomWalk(120);
    expect(analyse(input(candles), DEFAULT_SETTINGS).findings.some((f) => f.model === 'candle')).toBe(true);
    const off = analyse(input(candles), { ...DEFAULT_SETTINGS, models: { ...DEFAULT_SETTINGS.models, candle: false } });
    expect(off.findings.some((f) => f.model === 'candle')).toBe(false);
    expect(off.findings.length).toBeGreaterThan(0);
  });

  it('reports a module that throws in notes and keeps the others', () => {
    const boom = { name: 'boom', model: 'smc' as const, run: () => { throw new Error('exploded'); } };
    const result = analyse(input(randomWalk(120)), DEFAULT_SETTINGS, [...MODULES, boom]);
    expect(result.notes.join(' ')).toContain('boom');
    expect(result.notes.join(' ')).toContain('exploded');
    expect(result.findings.length).toBeGreaterThan(0);
  });

  it('lists the findings that set the bias', () => {
    const result = analyse(input(series([...FILL, ...RISE])), settings);
    expect(result.findings.some((f) => f.kind === 'bos' && f.direction === 'bullish')).toBe(true);
    expect(result.findings.some((f) => f.kind === 'premiumDiscount' && f.direction === 'bearish')).toBe(true);
    // Structure is bullish (+2); the last close sits in premium of the swing range (-1).
    expect(result.bias).toBe('bullish');
    expect(result.biasWhy).toHaveLength(2);
    expect(result.biasWhy[0]).toMatch(/structure.*bullish.*\(\+2\)/i);
    expect(result.biasWhy[1]).toMatch(/premium.*\(-1\)/i);
  });

  it('counts higher-timeframe structure and lists it separately', () => {
    const result = analyse(input(series([...FILL, ...RISE]), series(mirror([...FILL, ...RISE]))), settings);
    // +2 structure, -1 premium, -2 higher timeframe.
    expect(result.biasWhy).toHaveLength(3);
    expect(result.biasWhy.find((why) => /higher/i.test(why))).toMatch(/bearish.*\(-2\)/i);
    expect(result.bias).toBe('bearish');
  });

  it('returns no findings and no NaN levels for a flat series', () => {
    const flat = Array.from({ length: 60 }, () => [5, 5, 5, 5] as Bar);
    const oneDay = analyse(input(series(flat, 0, 60)), DEFAULT_SETTINGS);
    expect(oneDay.findings).toEqual([]);
    expect(oneDay.bias).toBe('neutral');
    // Over several days the previous day high and low are real levels, and only those.
    const days = analyse(input(series(flat)), DEFAULT_SETTINGS);
    expect(days.findings.map((f) => f.kind).sort()).toEqual(['pdh', 'pdl']);
    for (const f of days.findings) expect(f.levels.level).toBe(5);
  });

  it('sorts findings newest first with unique ids and finite levels', () => {
    const { findings } = analyse(input(randomWalk(300)), DEFAULT_SETTINGS);
    expect(findings.length).toBeGreaterThan(20);
    expect(new Set(findings.map((f) => f.id)).size).toBe(findings.length);
    for (let i = 1; i < findings.length; i += 1) expect(findings[i - 1].endTime).toBeGreaterThanOrEqual(findings[i].endTime);
    for (const f of findings) for (const v of Object.values(f.levels)) expect(Number.isFinite(v)).toBe(true);
  });
});

describe('no look-ahead', () => {
  const N = 300;
  const full = randomWalk(N);
  const STABLE = new Set(['bos', 'choch', 'mss', 'orderBlock', 'breakerBlock', 'fvg', 'ifvg', 'equalHighs', 'equalLows', 'sweep']);
  const stable = (f: Finding) => f.model === 'candle' || f.model === 'sd' || STABLE.has(f.kind);
  const shape = (f: Finding) => JSON.stringify([f.id, f.kind, f.direction, f.startTime, f.levels, f.evidence]);
  /** A swing is only known `swingStrength` bars after it forms, so equal highs/lows are detectable that much later. */
  const knownAt = (f: Finding) => Math.max(...f.evidence) + (f.kind.startsWith('equal') ? DEFAULT_SETTINGS.swingStrength * 3600 : 0);
  const firstTime = full[N - 200].time;

  it('findings detected on every prefix are the same findings the full series reports for those bars', () => {
    const whole = analyse(input(full), DEFAULT_SETTINGS).findings.filter(stable);
    let compared = 0;
    for (let n = N - 200; n < N - 1; n += 1) {
      const prefix = full.slice(0, n + 1);
      const cutoff = prefix[n].time;
      const early = analyse(input(prefix), DEFAULT_SETTINGS).findings.filter(stable).filter((f) => Math.min(...f.evidence) >= firstTime);
      const later = whole.filter((f) => knownAt(f) <= cutoff && Math.min(...f.evidence) >= firstTime);
      expect(early.map(shape).sort()).toEqual(later.map(shape).sort());
      compared += early.length;
    }
    expect(compared).toBeGreaterThan(5000);
  });
});

describe('readable numbers', () => {
  it('tidyNumbers rounds long decimals to 8 significant digits and leaves short numbers alone', () => {
    expect(tidyNumbers('MSS at 66363.21845535036 (-2) after 1.5x ATR 0.00012345678912')).toBe('MSS at 66363.218 (-2) after 1.5x ATR 0.00012345679');
    expect(tidyNumbers('level 1.0850 and 12 bars')).toBe('level 1.0850 and 12 bars');
  });
  it('findings and the bias reasons carry no raw floating point noise', () => {
    const modules = [{ name: 'noisy', model: 'structure' as const, run: (input: AnalysisInput): Finding[] => [{
      id: 'structure:bos:1', model: 'structure', kind: 'bos', direction: 'bullish', startTime: 1, endTime: input.candles[0].time,
      levels: { broken: 1 }, evidence: [1], reason: 'Close above 66363.21845535036', confidence: 'low', confidenceWhy: 'ATR 0.1234567891234', state: 'fresh',
    }] }];
    const r = analyse({ candles: randomWalk(60), timeframeSeconds: 3600, forexDay: true }, DEFAULT_SETTINGS, modules);
    expect(r.findings[0].reason).toBe('Close above 66363.218');
    expect(r.findings[0].confidenceWhy).toBe('ATR 0.12345679');
  });
});
