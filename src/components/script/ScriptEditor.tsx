'use client';

import { ChevronDown, FilePlus2, History, Play, Plus, Save, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ScriptWorker } from '@/lib/script/client';
import type { RunResult } from '@/lib/script/run';
import { BLANK_SCRIPT, TEMPLATES } from '@/lib/script/templates';
import { useEditor } from '@/store/editor';
import { useActivePane } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';
import { Menu, MenuItem, MenuLabel } from '@/components/ui/Menu';
import { chartRequest, isStrategySource } from './context';
import { CodeEditor } from './CodeEditor';
import { Reference } from './Reference';

export function ScriptEditor() {
  const { scriptId, name, source, open, edit } = useEditor();
  const scripts = useWorkspace((s) => s.scripts);
  const instances = useWorkspace((s) => s.chart.scripts);
  const errors = useActivePane((p) => p.scriptErrors);
  const [result, setResult] = useState<RunResult & { bars?: number } | null>(null);
  const [running, setRunning] = useState(false);
  const [help, setHelp] = useState(false);
  const worker = useRef<ScriptWorker | null>(null);
  useEffect(() => () => {
    worker.current?.dispose();
    worker.current = null;
  }, []);

  const saved = scripts.find((s) => s.id === scriptId);
  const dirty = !saved || saved.source !== source || saved.name !== name;
  const instance = instances.find((i) => i.scriptId === saved?.id);
  const chartError = instance && errors[instance.uid];

  /** Asks before unsaved work is replaced. */
  const replace = (id: string | null, nextName: string, nextSource: string) => {
    const untouched = !saved && (source === BLANK_SCRIPT || TEMPLATES.some((t) => t.source === source));
    if (dirty && !untouched && !window.confirm('Discard the unsaved changes in the editor?')) return;
    open(id, nextName, nextSource);
    setResult(null);
  };

  const save = () => {
    const id = useWorkspace.getState().saveScript(saved?.id ?? null, name, source);
    if (!id) return null;
    const stored = useWorkspace.getState().scripts.find((s) => s.id === id)!;
    open(id, stored.name, stored.source);
    return id;
  };

  const run = async () => {
    const request = chartRequest();
    if (!request.candles.length) {
      setResult({ ok: false, error: { message: 'The chart has no completed bars yet.', line: 1, column: 1 } });
      return;
    }
    setRunning(true);
    worker.current ??= new ScriptWorker();
    const outcome = await worker.current.run({ ...request, source, inputs: instance?.inputs ?? {} });
    setRunning(false);
    setResult({ ...outcome, bars: request.candles.length });
  };

  const addToChart = () => {
    const id = save();
    if (id) useWorkspace.getState().applyScript(id);
  };

  const remove = () => {
    if (!saved || !window.confirm(`Delete “${saved.name}”? It is removed from every chart.`)) return;
    useWorkspace.getState().deleteScript(saved.id);
    open(null, 'My script', BLANK_SCRIPT);
  };

  return (
    <div className="flex h-full min-h-0 flex-col" onKeyDown={(e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); void run(); }
    }}>
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line px-2 py-1">
        <Menu width={260} trigger={(_, toggle) => (
          <button type="button" className="btn !h-7" onClick={toggle} aria-label="Open script">Open <ChevronDown size={13} /></button>
        )}>
          {(close) => (
            <>
              <MenuLabel>My scripts</MenuLabel>
              {!scripts.length && <p className="px-3 py-1.5 text-mute">Nothing saved yet.</p>}
              {scripts.map((s) => (
                <MenuItem key={s.id} active={s.id === scriptId} hint={isStrategySource(s.source) ? 'Strategy' : 'Indicator'}
                  onClick={() => { replace(s.id, s.name, s.source); close(); }}>{s.name}</MenuItem>
              ))}
            </>
          )}
        </Menu>
        <Menu width={290} trigger={(_, toggle) => (
          <button type="button" className="btn !h-7" onClick={toggle} aria-label="New script"><FilePlus2 size={13} /> New</button>
        )}>
          {(close) => (
            <>
              <MenuItem onClick={() => { replace(null, 'My script', BLANK_SCRIPT); close(); }}>Blank indicator</MenuItem>
              <MenuLabel>Templates</MenuLabel>
              {TEMPLATES.map((t) => (
                <MenuItem key={t.id} hint={t.kind} onClick={() => { replace(null, t.name, t.source); close(); }}>{t.name}</MenuItem>
              ))}
            </>
          )}
        </Menu>
        <input aria-label="Script name" className="field !h-7 !w-44" maxLength={60} value={name} onChange={(e) => edit({ name: e.target.value })} />
        <button type="button" className="btn !h-7" onClick={save} disabled={!dirty}><Save size={13} /> {dirty ? 'Save' : 'Saved'}</button>
        <button type="button" className="btn btn-primary !h-7" onClick={addToChart} disabled={Boolean(instance) && !dirty}>
          <Plus size={13} /> {instance ? 'Update chart' : 'Add to chart'}
        </button>
        <button type="button" className="btn !h-7" onClick={() => void run()} disabled={running} title="Run on the chart’s bars (Ctrl+Enter)">
          <Play size={13} /> {running ? 'Running…' : 'Test run'}
        </button>
        <span className="ml-auto flex items-center gap-1.5">
          {saved && saved.versions.length > 0 && (
            <Menu width={240} trigger={(_, toggle) => (
              <button type="button" className="btn !h-7" onClick={toggle} aria-label="Version history"><History size={13} /> Versions</button>
            )}>
              {(close) => saved.versions.map((v) => (
                <MenuItem key={v.savedAt} hint={`${v.source.split('\n').length} lines`}
                  onClick={() => { edit({ source: v.source }); close(); }}>{new Date(v.savedAt).toLocaleString()}</MenuItem>
              ))}
            </Menu>
          )}
          <button type="button" className="btn !h-7" aria-pressed={help} onClick={() => setHelp(!help)}>Reference</button>
          {saved && <button type="button" className="btn !h-7" aria-label="Delete script" onClick={remove}><Trash2 size={13} /></button>}
        </span>
      </div>
      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_6rem] md:grid-cols-[minmax(0,1fr)_20rem] md:grid-rows-1">
        <CodeEditor value={source} onChange={(next) => edit({ source: next })} />
        <aside aria-label="Script output" aria-live="polite" className="min-h-0 overflow-auto border-t border-line p-2 text-xs md:border-t-0 md:border-l">
          {help ? <Reference /> : (
            <>
              {chartError && <p role="alert" className="mb-2 text-down">On the chart: {chartError}</p>}
              {!result && !chartError && (
                <p className="text-mute">
                  This language is modelled on Pine Script but is not Pine Script, so some TradingView scripts need changes.
                  “Test run” shows errors, warnings and log.info() messages.
                </p>
              )}
              {result && !result.ok && <p role="alert" className="text-down">Line {result.error.line}: {result.error.message}</p>}
              {result?.ok && (
                <div className="space-y-1">
                  <p className="text-up">Ran on {result.bars?.toLocaleString()} bars in {result.milliseconds} ms.</p>
                  <p className="text-mute">
                    {result.drawing.plots.length} plot(s), {result.drawing.shapes.length} marker(s)
                    {result.strategy && `, ${result.strategy.trades.length} trade(s). See the Strategy tester tab.`}
                  </p>
                  {result.warnings.map((w) => <p key={w} className="text-accent">{w}</p>)}
                  {result.logs.map((line, i) => <p key={i} className="font-mono">{line}</p>)}
                </div>
              )}
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
