'use client';

import { BellPlus, Copy, GripVertical, Lock, LockOpen, Rows2, Settings2, Trash2, Type } from 'lucide-react';
import { appearance, DRAWING_META, isPosition, supportsText, type DrawingStyle } from '@/lib/drawings/model';
import { draftAlert } from '@/lib/alerts/draft';
import { supportsDrawingAlert } from '@/lib/alerts/engine';
import { useRuntime } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';
import { IconButton } from '@/components/ui/IconButton';
import { useDraggable } from '@/components/ui/useDraggable';

/** Floating toolbar for the selected drawing. It can be dragged anywhere on its chart. */
export function DrawingEditor() {
  const drawing = useWorkspace((s) => s.drawings[s.chart.symbol]?.find((d) => d.id === s.selectedDrawing));
  const { ref, style: placement, handle } = useDraggable('forexcharts.drawingToolbar');
  if (!drawing) return null;
  const { updateDrawing, removeDrawing, copySelected, paste } = useWorkspace.getState();
  const look = appearance(drawing);
  const style = (patch: Partial<DrawingStyle>) => updateDrawing(drawing.id, { style: { ...drawing.style, ...patch } });
  const settings = (drawingTab: 'style' | 'text') => useRuntime.setState({ editingDrawing: drawing.id, drawingTab });
  const lined = !isPosition(drawing.type) && drawing.type !== 'measure';

  return (
    <div ref={ref} role="toolbar" aria-label="Selected drawing" style={placement}
      {...handle}
      className={`absolute z-20 flex w-max max-w-[calc(100%-1rem)] cursor-grab flex-wrap items-center gap-1 rounded-md border border-line bg-raised p-1 shadow-lg active:cursor-grabbing ${
        placement ? '' : 'right-20 bottom-8'
      }`}>
      <button type="button" data-drag-handle aria-label="Move toolbar (drag, or use the arrow keys)"
        className="flex h-7 w-4 cursor-grab touch-none items-center justify-center text-mute hover:text-ink">
        <GripVertical size={14} />
      </button>
      <span className="pr-1.5 text-xs text-mute select-none">{DRAWING_META[drawing.type].label}</span>
      {lined && (
        <>
          <input type="color" aria-label="Colour" className="h-7 w-8 cursor-pointer rounded bg-transparent"
            value={drawing.style.color} onChange={(e) => style({ color: e.target.value })} />
          <select aria-label="Line width" className="field !h-7 !w-auto" value={drawing.style.width}
            onChange={(e) => style({ width: Number(e.target.value) as DrawingStyle['width'] })}>
            {[1, 2, 3, 4].map((w) => <option key={w} value={w}>{w}px</option>)}
          </select>
          <select aria-label="Line style" className="field !h-7 !w-auto" value={drawing.style.dash}
            onChange={(e) => style({ dash: e.target.value as DrawingStyle['dash'] })}>
            <option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option>
          </select>
        </>
      )}
      {(drawing.type === 'rect' || drawing.type === 'channel') && (
        <IconButton label="Middle line" active={look.options.middleLine}
          onClick={() => updateDrawing(drawing.id, { options: { ...look.options, middleLine: !look.options.middleLine } })}>
          <Rows2 size={14} />
        </IconButton>
      )}
      {supportsText(drawing.type) && (
        <IconButton label="Edit text" onClick={() => settings('text')}><Type size={14} /></IconButton>
      )}
      {supportsDrawingAlert(drawing.type) && (
        <IconButton label="Add alert on this line"
          onClick={() => useRuntime.setState({ alertDraft: draftAlert({ kind: 'drawing', drawingId: drawing.id, op: 'cross' }) })}>
          <BellPlus size={14} />
        </IconButton>
      )}
      <IconButton label="Drawing settings" onClick={() => settings('style')}><Settings2 size={14} /></IconButton>
      <IconButton label={drawing.locked ? 'Unlock' : 'Lock'} active={drawing.locked}
        onClick={() => updateDrawing(drawing.id, { locked: !drawing.locked })}>
        {drawing.locked ? <Lock size={14} /> : <LockOpen size={14} />}
      </IconButton>
      <IconButton label="Duplicate" onClick={() => { copySelected(); paste(); }}><Copy size={14} /></IconButton>
      <IconButton label="Delete drawing" onClick={() => removeDrawing(drawing.id)}><Trash2 size={14} /></IconButton>
    </div>
  );
}
