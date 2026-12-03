'use client';

import { DRAWING_META, TOOL_SHORTCUTS, type DrawingType } from '@/lib/drawings/model';
import { useRuntime } from '@/store/runtime';
import { Dialog } from '@/components/ui/Dialog';

const GENERAL: Array<[string, string]> = [
  ['Type a letter', 'Search markets'],
  ['Type a number', 'Change interval'],
  ['Ctrl + K', 'Search markets'],
  ['Ctrl + Z', 'Undo'],
  ['Ctrl + Y', 'Redo'],
  ['Ctrl + C / Ctrl + V', 'Copy and paste a drawing'],
  ['Arrow keys', 'Move the selected drawing (with Shift: ten steps)'],
  ['Delete', 'Remove the selected drawing'],
  ['Esc', 'Put the tool away'],
  ['Enter', 'Finish a path'],
  ['Shift + click', 'Measure price, bars and time'],
  ['Hold Shift while drawing', 'Lock a line to horizontal, vertical or 45°; make a rectangle a square and an ellipse a circle'],
  ['Shift + drag a drawing', 'Move it only across or only up and down'],
  ['Ctrl + drag a drawing', 'Leave it and drag a copy away'],
  ['Ctrl + move a point', 'Turn the magnet on or off for that point'],
  ['Right click', 'Chart and drawing menu'],
  ['Alt + A', 'Reset to the latest bars'],
  ['Shift + → / ↓', 'Replay: step forward, play or pause'],
  ['?', 'This list'],
];

export function ShortcutsDialog() {
  const list = (title: string, rows: Array<[string, string]>) => (
    <section>
      <h3 className="mb-1 text-[11px] font-medium text-mute uppercase">{title}</h3>
      <dl>
        {rows.map(([keys, what]) => (
          <div key={keys} className="flex items-center justify-between gap-3 border-b border-line/60 py-1.5">
            <dt>{what}</dt>
            <dd><kbd className="rounded border border-line bg-panel px-1.5 py-0.5 font-sans text-[11px] whitespace-nowrap">{keys}</kbd></dd>
          </div>
        ))}
      </dl>
    </section>
  );
  const tools = (Object.entries(TOOL_SHORTCUTS) as Array<[DrawingType, string]>)
    .map(([tool, letter]): [string, string] => [`Alt + ${letter}`, DRAWING_META[tool].label]);

  return (
    <Dialog title="Keyboard shortcuts" onClose={() => useRuntime.getState().open(null)} width="max-w-2xl">
      <div className="grid content-start gap-x-8 gap-y-4 p-4 sm:grid-cols-2">
        {list('Chart', GENERAL)}
        {list('Drawing tools', tools)}
      </div>
    </Dialog>
  );
}
