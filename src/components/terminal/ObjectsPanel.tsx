'use client';

import { useRuntime } from '@/store/runtime';
import { DataWindow } from './DataWindow';
import { ObjectTree } from './ObjectTree';

const VIEWS = [['tree', 'Object tree'], ['data', 'Data window']] as const;

/** The side panel's object tree and data window. */
export function ObjectsPanel() {
  const view = useRuntime((s) => s.objectsView);
  return (
    <>
      <div role="tablist" aria-label="Object panel views" className="m-2 flex shrink-0 gap-1 rounded-lg bg-hover p-1">
        {VIEWS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => useRuntime.setState({ objectsView: id })}
            className={`touch-target flex-1 rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors ${view === id ? 'bg-panel text-ink shadow-sm' : 'text-mute hover:text-ink'}`}>
            {label}
          </button>
        ))}
      </div>
      {view === 'tree' ? <ObjectTree /> : <div className="min-h-0 flex-1 overflow-y-auto"><DataWindow stacked /></div>}
    </>
  );
}
