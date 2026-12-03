'use client';

import { useEffect, useState } from 'react';
import { validWebhook } from '@/lib/alerts/describe';
import { supportsDrawingAlert } from '@/lib/alerts/engine';
import { FREQUENCY_LABELS, OP_LABELS, type Alert, type CompareOp, type Condition, type Frequency } from '@/lib/alerts/model';
import { DRAWING_META } from '@/lib/drawings/model';
import { createInstance, getIndicator, INDICATORS } from '@/lib/indicators/registry';
import { findSymbol, SOURCE_NAMES } from '@/lib/market/symbols';
import { PRESET_TIMEFRAMES, requireTimeframe, timeframeLabel } from '@/lib/market/timeframes';
import { ScriptWorker } from '@/lib/script/client';
import { activePane, useRuntime } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';
import { chartRequest } from '@/components/script/context';
import { Dialog } from '@/components/ui/Dialog';
import { Row, Select, Toggle } from '@/components/ui/Fields';

const options = <T extends string>(labels: Record<T, string>) =>
  (Object.entries(labels) as Array<[T, string]>).map(([value, label]) => ({ value, label }));

/** Numeric field that keeps what is typed, including a half-written decimal. */
function NumberField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState(String(value));
  return (
    <input type="number" required step="any" aria-label={label} className="field !h-8 !w-40" value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(e.target.value === '' ? NaN : Number(e.target.value));
      }} />
  );
}

/** Local wall-clock text for a datetime-local input. */
const localInput = (ms: number) => new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

/** Alert conditions declared by a script, found by running it. */
function useScriptTitles(scriptId: string | null) {
  const [found, setFound] = useState<{ id: string; titles: string[]; error: string } | null>(null);
  const script = useWorkspace((s) => s.scripts.find((x) => x.id === scriptId));
  useEffect(() => {
    if (!script) return;
    const worker = new ScriptWorker();
    const request = chartRequest();
    void worker.run({ ...request, candles: request.candles.slice(-200), source: script.source, inputs: {} }).then((result) => {
      setFound(result.ok
        ? { id: script.id, titles: result.alerts.map((a) => a.title), error: '' }
        : { id: script.id, titles: [], error: `Line ${result.error.line}: ${result.error.message}` });
    });
    return () => worker.dispose();
  }, [script]);
  return found?.id === scriptId ? found : null;
}

export function AlertDialog({ draft }: { draft: Alert }) {
  const [alert, setAlert] = useState(draft);
  const [error, setError] = useState('');
  const drawings = useWorkspace((s) => s.drawings[draft.symbol]);
  const scripts = useWorkspace((s) => s.scripts);
  const exists = useWorkspace((s) => s.alerts.some((a) => a.id === draft.id));
  const condition = alert.condition;
  const titles = useScriptTitles(condition.kind === 'script' ? condition.scriptId : null);
  const lines = (drawings ?? []).filter((d) => supportsDrawingAlert(d.type));
  const market = findSymbol(alert.symbol)!;
  const close = () => useRuntime.setState({ alertDraft: null });
  const patch = (next: Partial<Alert>) => setAlert((a) => ({ ...a, ...next }));
  const set = (next: Condition) => patch({ condition: next });
  const notify = (next: Partial<Alert['notify']>) => patch({ notify: { ...alert.notify, ...next } });

  // A script condition needs a title; take the first once the script has been read.
  useEffect(() => {
    if (condition.kind === 'script' && titles?.titles.length && !titles.titles.includes(condition.title)) {
      setAlert((a) => ({ ...a, condition: { ...condition, title: titles.titles[0] } }));
    }
  }, [titles, condition]);

  const scriptCondition = (scriptId: string): Condition => ({
    kind: 'script', scriptId, title: '',
    inputs: useWorkspace.getState().chart.scripts.find((i) => i.scriptId === scriptId)?.inputs ?? {},
  });
  const indicatorCondition = (id: string): Condition => {
    const def = getIndicator(id)!;
    const placed = useWorkspace.getState().chart.indicators.find((i) => i.type === id);
    return {
      kind: 'indicator', indicator: id, plot: def.plots[0].key, op: 'cross', value: def.levels?.at(-1) ?? 0,
      params: (placed ?? createInstance(id)).params as Record<string, number | string>,
    };
  };
  const kind = (next: Condition['kind']) => {
    const price = activePane().legend.candle?.close ?? 0;
    if (next === 'price') set({ kind: 'price', op: 'cross', value: Number(price.toFixed(market.precision)) });
    else if (next === 'percent') set({ kind: 'percent', direction: 'either', percent: 1, bars: 1 });
    else if (next === 'indicator') set(indicatorCondition('rsi'));
    else if (next === 'drawing' && lines.length) set({ kind: 'drawing', drawingId: lines[0].id, op: 'cross' });
    else if (next === 'script' && scripts.length) set(scriptCondition(scripts[0].id));
  };

  const operator = (value: CompareOp, onChange: (op: CompareOp) => void) => (
    <Row label="Operator"><Select label="Operator" value={value} options={options(OP_LABELS)} onChange={onChange} /></Row>
  );

  const save = () => {
    const c = alert.condition;
    if ((c.kind === 'price' || c.kind === 'indicator') && !Number.isFinite(c.value)) return setError('Enter a value.');
    if (c.kind === 'percent' && !(c.percent > 0 && c.bars >= 1)) return setError('Enter a percentage above zero and at least 1 bar.');
    if (c.kind === 'script' && !c.title) return setError('Choose a script condition.');
    if ((alert.notify.email ?? '').trim() && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test((alert.notify.email ?? '').trim())) return setError('Enter a full email address.');
    if (alert.notify.webhookUrl.trim() && !validWebhook(alert.notify.webhookUrl.trim())) return setError('The webhook must be a full https:// address.');
    if (alert.expiresAt !== null && alert.expiresAt <= Date.now()) return setError('The expiry time has already passed.');
    const saved = useWorkspace.getState().saveAlert({
      ...alert,
      notify: { ...alert.notify, webhookUrl: alert.notify.webhookUrl.trim(), email: (alert.notify.email ?? '').trim() },
      status: 'active', createdAt: Date.now(), lastFiredAt: null, lastFiredBar: null,
    });
    if (!saved) return;
    close();
    useWorkspace.getState().notify(exists ? 'Alert updated.' : 'Alert created.');
  };

  const intervals = PRESET_TIMEFRAMES.flatMap((g) => g.ids);
  if (!intervals.includes(alert.timeframe)) intervals.push(alert.timeframe);
  const def = condition.kind === 'indicator' ? getIndicator(condition.indicator) : undefined;

  return (
    <Dialog title={`${exists ? 'Edit' : 'Create'} alert on ${market.ticker} (${SOURCE_NAMES[market.source]})`} onClose={close} width="max-w-md">
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <div className="flex flex-col gap-1 p-4">
          <Row label="Condition">
            <Select<Condition['kind']> label="Condition" value={condition.kind} onChange={kind} options={[
              { value: 'price', label: 'Price level' },
              { value: 'percent', label: 'Percentage move' },
              { value: 'indicator', label: 'Indicator value' },
              ...(lines.length ? [{ value: 'drawing' as const, label: 'Drawn line' }] : []),
              ...(scripts.length ? [{ value: 'script' as const, label: 'Script condition' }] : []),
            ]} />
          </Row>
          <Row label="Timeframe">
            <Select label="Timeframe" value={alert.timeframe} options={intervals.map((id) => ({ value: id, label: timeframeLabel(requireTimeframe(id).id) }))}
              onChange={(timeframe) => patch({ timeframe })} />
          </Row>

          {condition.kind === 'price' && (
            <>
              {operator(condition.op, (op) => set({ ...condition, op }))}
              <Row label="Price"><NumberField label="Price" value={condition.value} onChange={(value) => set({ ...condition, value })} /></Row>
            </>
          )}
          {condition.kind === 'percent' && (
            <>
              <Row label="Direction">
                <Select label="Direction" value={condition.direction} onChange={(direction) => set({ ...condition, direction })}
                  options={[{ value: 'either', label: 'Either way' }, { value: 'up', label: 'Up' }, { value: 'down', label: 'Down' }]} />
              </Row>
              <Row label="Move of at least (%)"><NumberField label="Percent" value={condition.percent} onChange={(percent) => set({ ...condition, percent })} /></Row>
              <Row label="Within bars"><NumberField label="Bars" value={condition.bars} onChange={(bars) => set({ ...condition, bars })} /></Row>
            </>
          )}
          {condition.kind === 'indicator' && def && (
            <>
              <Row label="Indicator">
                <Select label="Indicator" value={condition.indicator} onChange={(id) => set(indicatorCondition(id))}
                  options={INDICATORS.filter((d) => d.plots.length).map((d) => ({ value: d.id, label: d.name }))} />
              </Row>
              {def.inputs.filter((i) => i.type === 'int' || i.type === 'float').map((input) => (
                <Row key={`${def.id}-${input.key}`} label={input.label}>
                  <NumberField label={input.label} value={Number(condition.params[input.key] ?? input.default)}
                    onChange={(v) => set({ ...condition, params: { ...condition.params, [input.key]: v } })} />
                </Row>
              ))}
              {def.plots.length > 1 && (
                <Row label="Line">
                  <Select label="Line" value={condition.plot} options={def.plots.map((p) => ({ value: p.key, label: p.label }))} onChange={(plot) => set({ ...condition, plot })} />
                </Row>
              )}
              {operator(condition.op, (op) => set({ ...condition, op }))}
              <Row label="Value"><NumberField key={def.id} label="Value" value={condition.value} onChange={(value) => set({ ...condition, value })} /></Row>
            </>
          )}
          {condition.kind === 'drawing' && (
            <>
              <Row label="Line">
                <Select label="Line" value={condition.drawingId} onChange={(drawingId) => set({ ...condition, drawingId })}
                  options={lines.map((d, i) => ({ value: d.id, label: `${DRAWING_META[d.type].label} ${i + 1}${d.text ? ` (${d.text.slice(0, 16)})` : ''}` }))} />
              </Row>
              {operator(condition.op, (op) => set({ ...condition, op }))}
            </>
          )}
          {condition.kind === 'script' && (
            <>
              <Row label="Script">
                <Select label="Script" value={condition.scriptId} onChange={(id) => set(scriptCondition(id))}
                  options={scripts.map((s) => ({ value: s.id, label: s.name }))} />
              </Row>
              {!titles && <p className="text-mute">Reading the script…</p>}
              {titles?.error && <p role="alert" className="text-down">{titles.error}</p>}
              {titles && !titles.error && !titles.titles.length && <p className="text-down">This script has no alertcondition() or alert() call.</p>}
              {titles && titles.titles.length > 0 && (
                <Row label="Condition name">
                  <Select label="Condition name" value={condition.title} options={titles.titles.map((t) => ({ value: t, label: t }))}
                    onChange={(title) => set({ ...condition, title })} />
                </Row>
              )}
            </>
          )}

          <Row label="Trigger"><Select<Frequency> label="Trigger" value={alert.frequency} options={options(FREQUENCY_LABELS)} onChange={(frequency) => patch({ frequency })} /></Row>
          <Row label="Expires">
            <input type="datetime-local" aria-label="Expiry" className="field !h-8 !w-52"
              value={alert.expiresAt === null ? '' : localInput(alert.expiresAt)}
              onChange={(e) => patch({ expiresAt: e.target.value ? new Date(e.target.value).getTime() : null })} />
          </Row>
          <label className="mt-1 flex flex-col gap-1">
            <span>Message <span className="text-[11px] text-mute">Optional. {'{{ticker}} {{close}} {{interval}} {{time}}'}</span></span>
            <textarea className="field !h-16 py-1.5" maxLength={500} value={alert.message} onChange={(e) => patch({ message: e.target.value })} />
          </label>

          <h3 className="mt-2 text-[11px] font-medium text-mute">Tell me with</h3>
          <Row label="Pop-up on screen"><Toggle label="Pop-up" checked={alert.notify.popup} onChange={(popup) => notify({ popup })} /></Row>
          <Row label="Sound"><Toggle label="Sound" checked={alert.notify.sound} onChange={(sound) => notify({ sound })} /></Row>
          <Row label="Browser notification">
            <Toggle label="Browser notification" checked={alert.notify.browser} onChange={async (on) => {
              if (!on) return notify({ browser: false });
              if (typeof Notification === 'undefined') return setError('This browser does not support notifications.');
              const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
              if (permission === 'granted') notify({ browser: true });
              else setError('Notifications are blocked for this site. Allow them in your browser settings.');
            }} />
          </Row>
          <label className="flex flex-col gap-1">
            <span>Webhook URL <span className="text-[11px] text-mute">Optional, https only. Sent by our server; a failure is reported.</span></span>
            <input type="url" className="field" placeholder="https://" value={alert.notify.webhookUrl} onChange={(e) => notify({ webhookUrl: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1">
            <span>Email <span className="text-[11px] text-mute">Optional. Needs email set up on the server.</span></span>
            <input type="email" className="field" placeholder="you@example.com" value={alert.notify.email ?? ''} onChange={(e) => notify({ email: e.target.value })} />
          </label>
          <p className="mt-2 text-[11px] text-mute">
            Alerts are checked by this browser, so keep ChartingPips open in a tab. Watching a market that is not on screen
            uses extra requests from a metered data source.
          </p>
          {error && <p role="alert" className="text-down">{error}</p>}
        </div>
        <footer className="flex justify-end gap-2 border-t border-line p-3">
          <button type="button" className="btn" onClick={close}>Cancel</button>
          <button type="submit" className="btn btn-primary">{exists ? 'Save alert' : 'Create alert'}</button>
        </footer>
      </form>
    </Dialog>
  );
}
