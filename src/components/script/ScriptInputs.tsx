'use client';

import { useEffect, useState } from 'react';
import { ScriptWorker } from '@/lib/script/client';
import type { ScriptInput } from '@/lib/script/lang/interpreter';
import type { InputValue } from '@/lib/script/model';
import { useRuntime } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';
import { Dialog } from '@/components/ui/Dialog';
import { chartRequest } from './context';

/** Settings for a script on the chart, taken from the inputs the script declares. */
export function ScriptInputs({ uid }: { uid: string }) {
  const instance = useWorkspace((s) => s.chart.scripts.find((i) => i.uid === uid));
  const script = useWorkspace((s) => s.scripts.find((x) => x.id === instance?.scriptId));
  const [values, setValues] = useState<Record<string, InputValue>>(instance?.inputs ?? {});
  const [inputs, setInputs] = useState<ScriptInput[] | null>(null);
  const [error, setError] = useState('');
  const close = () => useRuntime.setState({ editingScript: null });

  useEffect(() => {
    if (!script) return;
    // Inputs are declared as the script runs, so run it over a few recent bars.
    const worker = new ScriptWorker();
    const request = chartRequest();
    void worker.run({ ...request, candles: request.candles.slice(-200), source: script.source, inputs: {} }).then((result) => {
      if (result.ok) setInputs(result.inputs);
      else setError(`Line ${result.error.line}: ${result.error.message}`);
    });
    return () => worker.dispose();
  }, [script]);

  if (!instance || !script) return null;
  const apply = () => {
    useWorkspace.getState().updateScriptInstance(uid, { inputs: values });
    close();
  };

  return (
    <Dialog title={script.name} onClose={close} width="max-w-md">
      <form onSubmit={(e) => { e.preventDefault(); apply(); }}>
        <div className="space-y-2 p-4">
          {error && <p role="alert" className="text-down">{error}</p>}
          {!error && !inputs && <p className="text-mute">Reading the script’s settings…</p>}
          {inputs && !inputs.length && <p className="text-mute">This script has no inputs. Add one with input.int() or similar.</p>}
          {inputs?.map((input) => {
            const value = values[input.title] ?? input.defaultValue;
            const set = (next: InputValue) => setValues({ ...values, [input.title]: next });
            return (
              <label key={input.title} className="flex items-center justify-between gap-4">
                <span>{input.title}</span>
                {input.type === 'bool' ? (
                  <input type="checkbox" className="size-4 accent-(--accent)" checked={Boolean(value)} onChange={(e) => set(e.target.checked)} />
                ) : input.options ? (
                  <select className="field !w-40" value={String(value)} onChange={(e) => set(e.target.value)}>
                    {input.options.map((o) => <option key={o}>{o}</option>)}
                  </select>
                ) : input.type === 'color' ? (
                  <input type="color" className="h-7 w-9 bg-transparent" value={String(value).slice(0, 7)} onChange={(e) => set(e.target.value)} />
                ) : input.type === 'string' ? (
                  <input className="field !w-40" maxLength={200} value={String(value)} onChange={(e) => set(e.target.value)} />
                ) : (
                  <input type="number" required className="field !w-40" min={input.min} max={input.max} step={input.type === 'int' ? 1 : 'any'}
                    value={String(value)} onChange={(e) => set(e.target.value === '' ? '' : Number(e.target.value))} />
                )}
              </label>
            );
          })}
        </div>
        <footer className="flex justify-between gap-2 border-t border-line p-3">
          <button type="button" className="btn" onClick={() => setValues({})}>Reset to defaults</button>
          <span className="flex gap-2">
            <button type="button" className="btn" onClick={close}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={!inputs}>Apply</button>
          </span>
        </footer>
      </form>
    </Dialog>
  );
}
