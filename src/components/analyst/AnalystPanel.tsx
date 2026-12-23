'use client';

import { useQuery } from '@tanstack/react-query';
import { PencilRuler, ScanEye, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { latestOnly } from '@/lib/analysis/latest';
import { explainEnabled, requestExplanation } from '@/lib/analysis/explainClient';
import { findingLabel, findingToDrawings } from '@/lib/analysis/drawings';
import type { Direction, Finding, FindingModel } from '@/lib/analysis/types';
import { Row, Toggle } from '@/components/ui/Fields';
import { tickerOf } from '@/lib/market/symbols';
import { requireTimeframe, timeframeSeconds } from '@/lib/market/timeframes';
import { useRuntime } from '@/store/runtime';
import { paneDocument, useWorkspace } from '@/store/workspace';
import { FindingRow } from './FindingRow';
import { useAnalysis } from './useAnalysis';

const MODEL_LABELS: Record<FindingModel, string> = {
  structure: 'Market structure', candle: 'Candle patterns', sd: 'Supply and demand', smc: 'Smart money (FVG, blocks, liquidity)',
  ict: 'ICT models', btmm: 'BTMM', pattern: 'Chart patterns',
};
/** Models with no detector yet are shown off and labelled, not hidden. */
const PARTIAL: FindingModel[] = ['ict', 'btmm', 'pattern'];
const GROUPS: Array<{ id: Direction; title: string; tone: string }> = [
  { id: 'bullish', title: 'Bullish', tone: 'text-up' }, { id: 'bearish', title: 'Bearish', tone: 'text-down' }, { id: 'neutral', title: 'Neutral', tone: 'text-mute' },
];
const NOT_TIME_BASED = new Set(['renko', 'kagi', 'pnf', 'linebreak', 'range']);
const PAGE = 30;

const MESSAGES: Record<string, string> = {
  nodata: 'No chart data yet. The analyst reads the closed bars of the chart’s own data source once they load.',
  toofew: 'Too few closed bars to analyse. Load more history (scroll left) or pick a longer timeframe.',
  empty: 'Nothing found on the closed bars with the rules and settings above.',
  idle: 'Auto-run is off. Press Analyse to read the closed bars.',
};

export function AnalystPanel() {
  const index = useWorkspace((s) => s.multi.active);
  const settings = useWorkspace((s) => s.analyst);
  const doc = useWorkspace((s) => paneDocument(s, index));
  const { result, run, replaying } = useAnalysis(index);
  const [more, setMore] = useState(false);
  const enabled = useQuery({ queryKey: ['analyst-explain-enabled'], queryFn: explainEnabled, staleTime: 10 * 60_000 }).data === true;
  const [explain, setExplain] = useState<{ state: 'idle' | 'loading' | 'done' | 'error'; text: string }>({ state: 'idle', text: '' });
  const { setAnalyst, commitDrawings, notify } = useWorkspace.getState();
  const analysis = result.analysis;
  const list = useMemo(() => (analysis?.findings ?? []), [analysis]);
  const shown = more ? list : list.slice(0, PAGE);
  const tfSeconds = timeframeSeconds(requireTimeframe(doc.timeframe));

  // A new analysis makes an earlier explanation out of date, including one still on its way.
  const latest = useRef(latestOnly());
  useEffect(() => { latest.current.cancel(); setExplain({ state: 'idle', text: '' }); }, [analysis]);
  const askExplain = () => {
    if (!analysis) return;
    const token = latest.current.start();
    setExplain({ state: 'loading', text: '' });
    requestExplanation({ symbol: doc.symbol, timeframe: doc.timeframe, bias: analysis.bias, findings: shown.slice(0, 40) })
      .then((text) => latest.current.isCurrent(token) && setExplain({ state: 'done', text }))
      .catch((error: Error) => latest.current.isCurrent(token) && setExplain({ state: 'error', text: error.message }));
  };

  const newest = () => list.reduce((t, f) => Math.max(t, f.endTime), 0) || Date.now() / 1000;
  const draw = (found: Finding[]) => {
    const state = useWorkspace.getState();
    const current = state.drawings[doc.symbol] ?? [];
    const made = found.flatMap((f) => findingToDrawings(f, newest(), tfSeconds));
    commitDrawings([...current, ...made], doc.symbol);
    notify(`Drew ${found.length === 1 ? findingLabel(found[0]) : `${found.length} findings`} on ${tickerOf(doc.symbol)}. Delete them from the object tree.`);
  };
  const show = (f: Finding) => useRuntime.getState().panes[index]?.controller?.showRange(f.startTime - 20 * tfSeconds);

  const busy = result.status === 'analysing';
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-3 p-3">
        <section aria-label="Analyst controls">
          <div className="mb-1 flex flex-wrap items-center gap-1">
            <button type="button" className="btn btn-primary !h-7" disabled={busy} onClick={run}>
              <ScanEye size={13} /> {busy ? 'Analysing…' : 'Analyse'}
            </button>
            {list.length > 0 && enabled && (
              <button type="button" className="btn !h-7" disabled={explain.state === 'loading'} onClick={askExplain}
                data-tip="Send these findings (not your bars) to an AI model for a written explanation">
                <Sparkles size={13} /> {explain.state === 'loading' ? 'Explaining…' : 'Explain'}
              </button>
            )}
            {list.length > 0 && (
              <button type="button" className="btn !h-7" onClick={() => draw(shown)} data-tip="Draw every finding in the list below">
                <PencilRuler size={13} /> Draw all ({shown.length})
              </button>
            )}
          </div>
          <p className="text-[11px] text-mute">
            {tickerOf(doc.symbol)} {doc.timeframe} · {result.closed} closed bars. The forming bar is never analysed.
            {replaying && ' Replay: only bars closed by the replay clock are used.'}
          </p>
          {NOT_TIME_BASED.has(doc.chartType) && (
            <p role="note" className="mt-1 text-[11px] text-mute">Analysing the source bars, not the {doc.chartType === 'pnf' ? 'Point & Figure' : doc.chartType} bricks the chart shows.</p>
          )}
          <details className="mt-1 text-[12px]">
            <summary className="cursor-pointer select-none text-mute">Settings</summary>
            <div className="mt-1">
              {(Object.keys(MODEL_LABELS) as FindingModel[]).map((m) => (
                PARTIAL.includes(m)
                  ? <p key={m} className="flex min-h-9 items-center justify-between gap-3 text-mute"><span>{MODEL_LABELS[m]}</span><span>not built yet</span></p>
                  : (
                    <Row key={m} label={MODEL_LABELS[m]}>
                      <Toggle label={MODEL_LABELS[m]} checked={settings.models[m]} onChange={(v) => setAnalyst({ models: { ...settings.models, [m]: v } })} />
                    </Row>
                  )
              ))}
              <Row label="Swing strength (bars each side)">
                <input type="number" min={1} max={10} aria-label="Swing strength" className="field !h-7 !w-16" value={settings.swingStrength}
                  onChange={(e) => setAnalyst({ swingStrength: Number(e.target.value) })} />
              </Row>
              <Row label="Run on every bar close"><Toggle label="Run on every bar close" checked={settings.autoRun} onChange={(v) => setAnalyst({ autoRun: v })} /></Row>
            </div>
          </details>
        </section>

        {result.status === 'error' && <p role="alert" className="text-down">The analysis failed: {result.message}. <button type="button" className="text-accent hover:underline" onClick={run}>Try again</button></p>}
        {MESSAGES[result.status] && <p role="status" className="text-mute">{MESSAGES[result.status]}</p>}
        {busy && !analysis && <p role="status" className="text-mute">Analysing…</p>}

        {analysis && (
          <>
            <section aria-label="Bias">
              <h3 className="font-semibold">Bias: <span className={analysis.bias === 'bullish' ? 'text-up' : analysis.bias === 'bearish' ? 'text-down' : 'text-mute'}>{analysis.bias}</span></h3>
              <ul className="text-[11px] leading-snug text-mute">{analysis.biasWhy.map((w) => <li key={w} className="[overflow-wrap:anywhere]">• {w}</li>)}</ul>
              {analysis.notes.map((n) => <p key={n} className="text-[11px] text-mute">Note: {n}</p>)}
            </section>
            {explain.state === 'done' && (
              <section aria-label="AI explanation" className="rounded border border-line bg-raised p-2.5">
                <p className="text-[13px] leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">{explain.text}</p>
                <p className="mt-1.5 text-[11px] text-mute">Written by an AI model from the findings above; check it against the chart.</p>
              </section>
            )}
            {explain.state === 'error' && <p role="alert" className="text-down">{explain.text}</p>}
            {GROUPS.map((g) => {
              const rows = shown.filter((f) => f.direction === g.id);
              if (!rows.length) return null;
              return (
                <section key={g.id} aria-label={`${g.title} findings`}>
                  <h3 className={`mb-0.5 font-semibold ${g.tone}`}>{g.title} ({rows.length})</h3>
                  <ul>{rows.map((f) => <FindingRow key={f.id} finding={f} onShow={() => show(f)} onDraw={() => draw([f])} />)}</ul>
                </section>
              );
            })}
            {list.length > PAGE && !more && (
              <button type="button" className="btn !h-7" onClick={() => setMore(true)}>Show all {list.length} findings</button>
            )}
          </>
        )}
        <p className="border-t border-line pt-2 text-[11px] text-mute">
          Rule-based detection, not advice. Nothing is drawn until you press a draw button. ICT and BTMM ideas are one codified interpretation, not the only one.
        </p>
      </div>
    </div>
  );
}
