'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { closedBars, closedKey, runAnalysis, type RunResult } from '@/lib/analysis/run';
import { findSymbol } from '@/lib/market/symbols';
import { requireTimeframe } from '@/lib/market/timeframes';
import { useReplay } from '@/store/replay';
import { useRuntime } from '@/store/runtime';
import { paneDocument, useWorkspace } from '@/store/workspace';

const IDLE: RunResult = { status: 'idle', analysis: null, closed: 0 };
/** How often the closed bars are checked for a change. A cheap look, never a re-render. */
const WATCH_MS = 1000;

/**
 * Runs the analyst over one chart's source bars. It runs on mount, when a bar closes (or a closed bar
 * is corrected), when the market, timeframe or settings change, and on `run()`; never on a tick of the
 * forming bar.
 */
export function useAnalysis(paneIndex: number): { result: RunResult; run: () => void; replaying: boolean } {
  const settings = useWorkspace((s) => s.analyst);
  const symbol = useWorkspace((s) => paneDocument(s, paneIndex).symbol);
  const timeframe = useWorkspace((s) => paneDocument(s, paneIndex).timeframe);
  const replaying = useReplay((s) => s.status === 'on');
  const [result, setResult] = useState<RunResult>(IDLE);
  const lastKey = useRef('');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  /** What the analysis would be run on right now, as a key and a way to run it. */
  const snapshot = useCallback(() => {
    const pane = useRuntime.getState().panes[paneIndex];
    const replay = useReplay.getState();
    const tf = requireTimeframe(timeframe);
    // The chart may still hold the previous market's bars while the new ones load.
    const candles = pane?.controller && pane.dataKey === `${symbol}|${timeframe}` ? pane.controller.bars : [];
    const now = replay.status === 'on' ? replay.now : Date.now() / 1000;
    const key = `${symbol}|${timeframe}|${replay.status === 'on'}|${JSON.stringify(settings)}|${closedKey(closedBars(candles, tf, now))}`;
    const forexDay = (() => { const c = findSymbol(symbol)?.category; return c !== 'crypto' && c !== 'synthetics'; })();
    return { key, input: { candles, timeframe: tf, now, forexDay, settings } };
  }, [paneIndex, symbol, timeframe, settings]);

  const execute = useCallback(() => {
    const { key, input } = snapshot();
    lastKey.current = key;
    clearTimeout(timer.current);
    setResult((r) => ({ ...r, status: 'analysing' }));
    // Let the "analysing" state paint before the work.
    timer.current = setTimeout(() => setResult(runAnalysis(input)), 0);
  }, [snapshot]);

  useEffect(() => {
    lastKey.current = '';
    if (!settings.autoRun) { setResult(IDLE); return; }
    const check = () => { if (snapshot().key !== lastKey.current) execute(); };
    check();
    const id = setInterval(check, WATCH_MS);
    return () => { clearInterval(id); clearTimeout(timer.current); };
  }, [snapshot, execute, settings.autoRun]);

  return { result, run: execute, replaying };
}
