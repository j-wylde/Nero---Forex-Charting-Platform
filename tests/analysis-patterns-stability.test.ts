import { describe, expect, it } from 'vitest';
import { analyse } from '@/lib/analysis/engine';
import { DEFAULT_SETTINGS, type Finding } from '@/lib/analysis/types';
import type { Candle } from '@/lib/market/types';
import { randomWalk, zigzag } from './fixtures/analysis';

const patterns = (candles: Candle[]) =>
  analyse({ candles, timeframeSeconds: 3600, forexDay: true }, DEFAULT_SETTINGS).findings.filter((f) => f.model === 'pattern');
const overlap = (a: Finding, b: Finding) => !(a.endTime < b.startTime || a.startTime > b.endTime);
// Rule sets stack separately: a flag may sit inside a double top. Within one rule set and side nothing may overlap.
const TOP = /Top$|^headShoulders$/;
const BOTTOM = /Bottom$|^inverseHeadShoulders$/;
const BEAR_FLAG = /^bearFlag$/;
const BULL_FLAG = /^bullFlag$/;
const family = (found: Finding[], kinds: RegExp) => found.filter((f) => kinds.test(f.kind));
function expectDisjoint(found: Finding[]) {
  for (let i = 0; i < found.length; i += 1) for (let j = i + 1; j < found.length; j += 1) {
    expect(overlap(found[i], found[j]), `${found[i].id} overlaps ${found[j].id}`).toBe(false);
  }
}

describe('no stacks of near-identical patterns', () => {
  it('four level peaks give one top pattern, not a triple top per window', () => {
    const found = patterns(zigzag([90, 120, 108, 120, 108, 120, 108, 120, 108]));
    expect(family(found, TOP).filter((f) => /Top$/.test(f.kind))).toHaveLength(1);
    expectDisjoint(family(found, TOP));
    expectDisjoint(family(found, BOTTOM));
  });

  it('a long alternating run gives a handful of findings, not one per window', () => {
    const turns = Array.from({ length: 60 }, (_, i) => (i % 2 === 0 ? 108 : 120));
    const found = patterns(zigzag(turns));
    expect(found.length).toBeLessThanOrEqual(6);
  });

  it('over random walks, same-family patterns never overlap and ids are unique', () => {
    for (let seed = 1; seed <= 12; seed += 1) {
      const found = patterns(randomWalk(600, seed));
      expect(new Set(found.map((f) => f.id)).size).toBe(found.length);
      for (const kinds of [TOP, BOTTOM, BEAR_FLAG, BULL_FLAG]) expectDisjoint(family(found, kinds));
    }
  });
});

describe('a confirmed pattern stays confirmed when later bars arrive', () => {
  it('a broken double top is not swallowed by a third peak that forms after the break', () => {
    const turns = [100, 90, 120, 108, 120, 98, 120, 108];
    const found = patterns(zigzag(turns));
    const double = found.find((f) => f.kind === 'doubleTop');
    expect(double?.state).toBe('mitigated');
    expect(found.some((f) => f.kind === 'tripleTop' && f.startTime === double?.startTime)).toBe(false);
  });

  it('over random walks, a mitigated or invalidated pattern keeps its id, state and end time on every longer prefix', () => {
    let checked = 0;
    for (const seed of [1, 3, 4, 5]) {
      const bars = randomWalk(400, seed);
      const resolved = new Map<string, Finding>();
      for (let n = 60; n <= bars.length; n += 2) {
        const now = new Map(patterns(bars.slice(0, n)).map((f) => [f.id, f]));
        for (const [id, before] of resolved) {
          const after = now.get(id);
          expect(after, `${id} vanished at ${n} bars (seed ${seed})`).toBeDefined();
          expect(after!.state).toBe(before.state);
          expect(after!.endTime).toBe(before.endTime);
          checked += 1;
        }
        for (const f of now.values()) if (f.state !== 'fresh') resolved.set(f.id, f);
      }
    }
    expect(checked).toBeGreaterThan(50);
  });
});
