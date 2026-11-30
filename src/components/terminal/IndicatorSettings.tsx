'use client';

import { useState } from 'react';
import { SOURCES } from '@/lib/indicators/definitions';
import { defaultParams, getIndicator, sanitizeParams } from '@/lib/indicators/registry';
import type { IndicatorInstance, Params } from '@/lib/indicators/types';
import { useRuntime } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';
import { Dialog } from '@/components/ui/Dialog';

export function IndicatorSettings({ uid }: { uid: string }) {
  const instance = useWorkspace((s) => s.chart.indicators.find((i) => i.uid === uid));
  const [params, setParams] = useState<Params>(instance?.params ?? {});
  const [styles, setStyles] = useState<IndicatorInstance['styles']>(instance?.styles ?? {});
  const def = instance && getIndicator(instance.type);
  const close = () => useRuntime.setState({ editingIndicator: null });
  if (!instance || !def) return null;

  const apply = () => {
    useWorkspace.getState().updateIndicator(uid, { params: sanitizeParams(def, params), styles });
    close();
  };
  const style = (key: string, patch: IndicatorInstance['styles'][string]) =>
    setStyles((s) => ({ ...s, [key]: { ...s[key], ...patch } }));

  return (
    <Dialog title={def.name} onClose={close} width="max-w-md">
      <form onSubmit={(e) => { e.preventDefault(); apply(); }}>
        <div className="space-y-2 p-4">
          {!def.inputs.length && !def.plots.length && <p className="text-mute">This indicator has no settings.</p>}
          {def.inputs.map((input) => (
            <label key={input.key} className="flex items-center justify-between gap-4">
              <span>{input.label}</span>
              {input.type === 'bool' ? (
                <input type="checkbox" className="size-4 accent-(--accent)" checked={Boolean(params[input.key] ?? input.default)}
                  onChange={(e) => setParams({ ...params, [input.key]: e.target.checked })} />
              ) : input.type === 'source' ? (
                <select className="field !w-36" value={String(params[input.key] ?? input.default)}
                  onChange={(e) => setParams({ ...params, [input.key]: e.target.value })}>
                  {SOURCES.map((s) => <option key={s}>{s}</option>)}
                </select>
              ) : (
                <input type="number" required className="field !w-36" min={input.min} max={input.max}
                  step={input.type === 'int' ? 1 : 'any'}
                  value={String(params[input.key] ?? input.default)}
                  onChange={(e) => setParams({ ...params, [input.key]: e.target.value === '' ? '' : Number(e.target.value) })} />
              )}
            </label>
          ))}
          {def.plots.length > 0 && <h3 className="pt-2 text-[11px] font-medium text-mute">Lines</h3>}
          {def.plots.map((plot) => (
            <div key={plot.key} className="flex items-center gap-2">
              <label className="flex flex-1 items-center gap-2">
                <input type="checkbox" className="size-4 accent-(--accent)" checked={styles[plot.key]?.visible !== false}
                  onChange={(e) => style(plot.key, { visible: e.target.checked })} />
                {plot.label}
              </label>
              <input type="color" aria-label={`${plot.label} colour`} className="h-7 w-9 bg-transparent"
                value={styles[plot.key]?.color ?? plot.color} onChange={(e) => style(plot.key, { color: e.target.value })} />
              <select aria-label={`${plot.label} width`} className="field !w-20" value={styles[plot.key]?.width ?? plot.width ?? 1}
                onChange={(e) => style(plot.key, { width: Number(e.target.value) as 1 | 2 | 3 })}>
                {[1, 2, 3].map((w) => <option key={w} value={w}>{w}px</option>)}
              </select>
            </div>
          ))}
        </div>
        <footer className="flex justify-between gap-2 border-t border-line p-3">
          <button type="button" className="btn" onClick={() => { setParams(defaultParams(def)); setStyles({}); }}>Reset to defaults</button>
          <span className="flex gap-2">
            <button type="button" className="btn" onClick={close}>Cancel</button>
            <button type="submit" className="btn btn-primary">Apply</button>
          </span>
        </footer>
      </form>
    </Dialog>
  );
}
