import { describe, expect, it } from 'vitest';
import { analyse, MODULES } from '@/lib/analysis/engine';
import { parseExplainRequest } from '@/lib/analysis/explain';
import { closedBars, runAnalysis } from '@/lib/analysis/run';
import { DEFAULT_SETTINGS, type AnalysisInput, type Finding } from '@/lib/analysis/types';
import type { Candle } from '@/lib/market/types';
import { requireTimeframe } from '@/lib/market/timeframes';
import { randomWalk, zigzag } from './fixtures/analysis';

const ONE_HOUR = requireTimeframe('1h');
const input = (candles: Candle[]): AnalysisInput => ({ candles, timeframeSeconds: 3600, forexDay: true });
const patterns = (candles: Candle[], settings = DEFAULT_SETTINGS) => analyse(input(candles), settings).findings.filter((f) => f.model === 'pattern');

/** Warm-up leg, then a double top whose neckline is 107.7. */
const DOUBLE_TOP = [100, 90, 120, 108, 120, 112];
const withBreakout = zigzag([...DOUBLE_TOP, 100]);
const neckline = 107.7;
const breakIndex = withBreakout.findIndex((c, i) => i > 30 && c.close < neckline);

describe('pattern modules', () => {
  it('registers the three pattern rule sets', () => {
    expect(MODULES.filter((m) => m.model === 'pattern').map((m) => m.name)).toEqual(['reversal patterns', 'triangles, wedges and channels', 'flags']);
  });

  it('analyse runs the pattern modules and returns pattern findings on a built double top series', () => {
    const found = patterns(zigzag(DOUBLE_TOP));
    expect(found.map((f) => f.kind)).toContain('doubleTop');
  });

  it('turning the pattern model off removes every pattern finding and keeps the other models', () => {
    const candles = zigzag([...DOUBLE_TOP, 118, 100, 110, 100, 110]);
    const on = analyse(input(candles), DEFAULT_SETTINGS);
    expect(on.findings.some((f) => f.model === 'pattern')).toBe(true);
    const off = analyse(input(candles), { ...DEFAULT_SETTINGS, models: { ...DEFAULT_SETTINGS.models, pattern: false } });
    expect(off.findings.some((f) => f.model === 'pattern')).toBe(false);
    expect(off.findings.length).toBeGreaterThan(0);
  });

  it('a confirmed pattern adds one line to biasWhy; an unbroken one adds none', () => {
    const has = (candles: Candle[]) => analyse(input(candles), DEFAULT_SETTINGS).biasWhy.filter((l) => l.startsWith('Chart pattern:'));
    // Two highs and a pullback and nothing else: forming, so no line.
    expect(has(zigzag([90, 120, 108, 120, 112]))).toEqual([]);
    const lines = has(withBreakout);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^Chart pattern: a confirmed double top points bearish \(-1\)$/);
  });
});

describe('closed bars only', () => {
  it('a breakout made only by the still-forming bar is not reported as broken', () => {
    expect(breakIndex).toBeGreaterThan(30);
    const bar = (i: number) => withBreakout[i];
    const feed = withBreakout.slice(0, breakIndex + 1);
    const stateAt = (now: number) => {
      const result = runAnalysis({ candles: feed, timeframe: ONE_HOUR, now, forexDay: true, settings: DEFAULT_SETTINGS });
      return result.analysis?.findings.find((f) => f.kind === 'doubleTop')?.state;
    };
    expect(stateAt(bar(breakIndex).time + 1800)).toBe('fresh'); // the breakout bar is still forming
    expect(stateAt(bar(breakIndex).time + 3600)).toBe('mitigated'); // it has closed
    expect(closedBars(feed, ONE_HOUR, bar(breakIndex).time + 1800)).toHaveLength(breakIndex);
  });
});

describe('no look-ahead', () => {
  // A range, a double top, a head and shoulders, then another range, padded to about 300 bars.
  const turns = [
    100, 110, 100, 110, 100, 110, 100, 110, 100,
    90, 120, 108, 120, 112,
    90, 110, 100, 120, 100, 110, 104,
    100, 110, 100, 110, 100, 110, 100, 110, 100, 110, 100, 110, 100, 110, 100,
  ];
  const full = zigzag(turns);
  const strengthBars = DEFAULT_SETTINGS.swingStrength * 3600;
  const same = (a: Finding, b: Finding) => {
    if (a.startTime !== b.startTime || JSON.stringify(a.evidence) !== JSON.stringify(b.evidence)) return false;
    if (JSON.stringify(a.lines?.map((l) => l.from)) !== JSON.stringify(b.lines?.map((l) => l.from))) return false;
    // A consolidation's levels are read at its end bar, which moves while it is unbroken; the others are fixed.
    const moving = ['range', 'ascendingTriangle', 'descendingTriangle', 'symmetricalTriangle', 'risingWedge', 'fallingWedge', 'channelUp', 'channelDown'];
    return moving.includes(a.kind) || JSON.stringify(a.levels) === JSON.stringify(b.levels);
  };

  it('a pattern found on a prefix is unchanged on the full series, or has since broken or failed', () => {
    const fullById = new Map(patterns(full).map((f) => [f.id, f]));
    let compared = 0;
    for (let n = 40; n < full.length; n += 1) {
      const prefix = full.slice(0, n);
      const end = prefix[prefix.length - 1].time;
      for (const f of patterns(prefix)) {
        if (f.state !== 'fresh' || Math.max(...f.evidence) > end - strengthBars) continue;
        const later = fullById.get(f.id);
        if (!later) continue;
        compared += 1;
        if (later.state === 'fresh') expect(same(f, later), `${f.id} at ${n}`).toBe(true);
        else expect(['mitigated', 'invalidated']).toContain(later.state);
      }
    }
    expect(compared).toBeGreaterThan(20);
  });
});

describe('explain request', () => {
  it('drops lines', () => {
    const [f] = patterns(zigzag(DOUBLE_TOP));
    expect(f.lines?.length).toBeGreaterThan(0);
    const parsed = parseExplainRequest({ symbol: 'EURUSD', timeframe: '1h', bias: 'neutral', findings: [f] });
    expect(parsed.findings[0]).not.toHaveProperty('lines');
    expect(parsed.findings[0].kind).toBe(f.kind);
  });
});

describe('finite numbers', () => {
  it('every pattern finding has finite levels, lines and times over a seeded random walk', () => {
    const found = patterns(randomWalk(600, 3));
    for (const f of found) {
      for (const v of [f.startTime, f.endTime, ...f.evidence, ...Object.values(f.levels)]) expect(Number.isFinite(v)).toBe(true);
      for (const l of f.lines ?? []) for (const v of [l.from.time, l.from.price, l.to.time, l.to.price]) expect(Number.isFinite(v)).toBe(true);
    }
  });
});
