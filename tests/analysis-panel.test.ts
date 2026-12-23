import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '@/lib/analysis/types';
import { closedBars, closedKey, runAnalysis } from '@/lib/analysis/run';
import { requireTimeframe } from '@/lib/market/timeframes';
import { randomWalk } from './fixtures/analysis';

const H1 = requireTimeframe('1h');
const bars = randomWalk(120);
/** A moment inside the newest bar, so that bar is still forming. */
const midNewest = bars[bars.length - 1].time + 1800;

describe('closedBars', () => {
  it('drops the forming newest bar', () => {
    const closed = closedBars(bars, H1, midNewest);
    expect(closed).toHaveLength(bars.length - 1);
    expect(closed[closed.length - 1].time).toBe(bars[bars.length - 2].time);
  });
  it('keeps the newest bar once its period has ended', () => {
    expect(closedBars(bars, H1, bars[bars.length - 1].time + 3600)).toHaveLength(bars.length);
  });
  it('in replay never returns a bar after the replay clock', () => {
    const clock = bars[50].time + 3600; // bar 50 has just closed
    const closed = closedBars(bars, H1, clock);
    expect(closed).toHaveLength(51);
    expect(closed.every((c) => c.time + 3600 <= clock)).toBe(true);
  });
  it('returns an empty list for no bars', () => {
    expect(closedBars([], H1, 1e9)).toEqual([]);
  });
});

describe('closedKey', () => {
  it('does not change when only the forming bar moves', () => {
    const moved = bars.map((c, i) => (i === bars.length - 1 ? { ...c, close: c.close + 5, high: c.high + 5 } : c));
    expect(closedKey(closedBars(moved, H1, midNewest))).toBe(closedKey(closedBars(bars, H1, midNewest)));
  });
  it('changes when a bar closes', () => {
    expect(closedKey(closedBars(bars, H1, bars[bars.length - 1].time + 3600))).not.toBe(closedKey(closedBars(bars, H1, midNewest)));
  });
  it('changes when a closed bar is corrected', () => {
    const fixed = bars.map((c, i) => (i === bars.length - 2 ? { ...c, close: c.close + 1 } : c));
    expect(closedKey(closedBars(fixed, H1, midNewest))).not.toBe(closedKey(closedBars(bars, H1, midNewest)));
  });
});

describe('runAnalysis', () => {
  const input = (candles: typeof bars, now: number) => ({ candles, timeframe: H1, now, forexDay: true, settings: DEFAULT_SETTINGS });
  it('reports no data for an empty source', () => {
    expect(runAnalysis(input([], 1e9)).status).toBe('nodata');
  });
  it('a source with 10 bars reports the too-few-bars state', () => {
    const few = randomWalk(10);
    const r = runAnalysis(input(few, few[9].time + 3600));
    expect(r.status).toBe('toofew');
    expect(r.analysis).toBeNull();
  });
  it('a source of 31 bars of which one is forming reports too few', () => {
    const b = randomWalk(30);
    expect(runAnalysis(input(b, b[29].time + 1800)).status).toBe('toofew');
  });
  it('analyses only closed bars: findings never start on the forming bar', () => {
    const r = runAnalysis(input(bars, midNewest));
    expect(['ready', 'empty']).toContain(r.status);
    const forming = bars[bars.length - 1].time;
    expect(r.analysis!.findings.every((f) => f.startTime < forming && f.endTime < forming + 1)).toBe(true);
  });
  it('reports ready with findings on a long series', () => {
    const long = randomWalk(400, 11);
    const r = runAnalysis(input(long, long[399].time + 3600));
    expect(r.status).toBe('ready');
    expect(r.analysis!.findings.length).toBeGreaterThan(0);
  });
  it('turns a thrown engine error into the error state', () => {
    const r = runAnalysis({ ...input(bars, midNewest), settings: null as never });
    expect(r.status).toBe('error');
    expect(r.message).toBeTruthy();
  });
});

import { afterEach, vi } from 'vitest';
import { explainEnabled, requestExplanation } from '@/lib/analysis/explainClient';

describe('explain client', () => {
  afterEach(() => vi.unstubAllGlobals());
  const req = { symbol: 'DERIV:EURUSD', timeframe: '1h', bias: 'bullish' as const, findings: [] };
  it('explainEnabled is false when the server says so or cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ enabled: false }))));
    expect(await explainEnabled()).toBe(false);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    expect(await explainEnabled()).toBe(false);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ enabled: true }))));
    expect(await explainEnabled()).toBe(true);
  });
  it('requestExplanation returns the text, and the server’s own message on failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ text: 'Fine.' }))));
    expect(await requestExplanation(req)).toBe('Fine.');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { message: 'You have used today’s 20 AI explanations' } }), { status: 429 })));
    await expect(requestExplanation(req)).rejects.toThrow('You have used today’s 20 AI explanations');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>oops</html>', { status: 500 })));
    await expect(requestExplanation(req)).rejects.toThrow(/could not be reached|failed/i);
  });
});

import { latestOnly } from '@/lib/analysis/latest';

describe('latestOnly (a late explanation must not land on newer findings)', () => {
  it('only the newest request is current', () => {
    const guard = latestOnly();
    const a = guard.start();
    const b = guard.start();
    expect(guard.isCurrent(a)).toBe(false);
    expect(guard.isCurrent(b)).toBe(true);
  });
  it('cancel makes every earlier request stale', () => {
    const guard = latestOnly();
    const a = guard.start();
    guard.cancel();
    expect(guard.isCurrent(a)).toBe(false);
    expect(guard.isCurrent(guard.start())).toBe(true);
  });
});
