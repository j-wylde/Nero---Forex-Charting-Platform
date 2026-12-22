import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_LIMITS } from '@/lib/entitlements';
import { DEFAULT_SETTINGS } from '@/lib/analysis/types';
import { planWrites, type Repository } from '@/lib/persistence/sync';
import { defaultPersisted, pickPersisted, PERSISTED_KEYS, sanitizeAnalyst, sanitizePersisted, useWorkspace } from '@/store/workspace';

const state = () => useWorkspace.getState();
beforeEach(() => useWorkspace.setState({ ...defaultPersisted(), limits: DEFAULT_LIMITS }));

describe('analyst settings', () => {
  it('sanitizeAnalyst clamps swingStrength to 1..10 and drops unknown models', () => {
    expect(sanitizeAnalyst({ swingStrength: 99 }).swingStrength).toBe(10);
    expect(sanitizeAnalyst({ swingStrength: -4 }).swingStrength).toBe(1);
    expect(sanitizeAnalyst({ swingStrength: 'x' }).swingStrength).toBe(DEFAULT_SETTINGS.swingStrength);
    expect(sanitizeAnalyst({ swingStrength: 4.6 }).swingStrength).toBe(5);
    const s = sanitizeAnalyst({ models: { smc: false, bogus: true }, autoRun: 0 });
    expect(s.models.smc).toBe(false);
    expect(Object.keys(s.models)).not.toContain('bogus');
    expect(Object.keys(s.models).sort()).toEqual(Object.keys(DEFAULT_SETTINGS.models).sort());
    expect(s.autoRun).toBe(false);
    expect(sanitizeAnalyst(null)).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeAnalyst('junk')).toEqual(DEFAULT_SETTINGS);
  });

  it('defaultPersisted includes analyst defaults', () => {
    expect(defaultPersisted().analyst).toEqual(DEFAULT_SETTINGS);
  });

  it('analyst survives a persist and restore round trip', () => {
    state().setAnalyst({ swingStrength: 6, models: { ...DEFAULT_SETTINGS.models, candle: false } });
    const restored = sanitizePersisted(JSON.parse(JSON.stringify(pickPersisted(state()))));
    expect(restored.analyst.swingStrength).toBe(6);
    expect(restored.analyst.models.candle).toBe(false);
    expect(restored.analyst.models.smc).toBe(true);
  });

  it('setAnalyst merges a patch and sanitises it', () => {
    state().setAnalyst({ swingStrength: 50 });
    expect(state().analyst.swingStrength).toBe(10);
    expect(state().analyst.autoRun).toBe(true);
  });

  it('analyst is in PERSISTED_KEYS and is synced as a preference', async () => {
    expect(PERSISTED_KEYS).toContain('analyst');
    const base = pickPersisted(state());
    const next = { ...base, analyst: { ...base.analyst, swingStrength: 7 } };
    const calls: string[] = [];
    const repo = { savePreferences: async () => { calls.push('preferences'); } } as unknown as Repository;
    for (const write of planWrites(base, next, repo)) await write();
    expect(calls).toEqual(['preferences']);
  });

  it('analyst is a right sidebar tab that survives sanitising', () => {
    const s = sanitizePersisted({ panels: { ...defaultPersisted().panels, rightTab: 'analyst' } });
    expect(s.panels.rightTab).toBe('analyst');
  });
});
