'use client';

import { BellPlus, Copy, GripVertical, Lock, LockOpen, MoveHorizontal, PaintBucket, Rows2, Settings2, Trash2, Type } from 'lucide-react';
import {
  appearance, DRAWING_META, isPosition, supportsExtend, supportsFill, supportsLevels, supportsLineStyle,
  supportsMiddleLine, supportsText, type DrawingOptions, type DrawingStyle,
} from '@/lib/drawings/model';
import { visibleOn } from '@/lib/drawings/visibility';
import { requireTimeframe } from '@/lib/market/timeframes';
import { draftAlert } from '@/lib/alerts/draft';
import { supportsDrawingAlert } from '@/lib/alerts/engine';
import { useRuntime } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';
import { IconButton } from '@/components/ui/IconButton';
import { useDraggable } from '@/components/ui/useDraggable';

const ICON = { size: 19, strokeWidth: 1.6 } as const;

/** Floating toolbar for the selected drawing. It can be dragged anywhere on its chart. */
export function DrawingEditor() {
  const drawing = useWorkspace((s) => s.drawings[s.chart.symbol]?.find((d) => d.id === s.selectedDrawing));
  const timeframe = useWorkspace((s) => s.chart.timeframe);
  const chartType = useWorkspace((s) => s.chart.chartType);
  const { ref, style: placement, handle } = useDraggable('forexcharts.drawingToolbar');
  if (!drawing || !visibleOn(drawing.visibility, requireTimeframe(timeframe), chartType)) return null;
  const { updateDrawing, removeDrawing, cloneDrawing } = useWorkspace.getState();
  const look = appearance(drawing);
  const type = drawing.type;
  const style = (patch: Partial<DrawingStyle>) => updateDrawing(drawing.id, { style: { ...drawing.style, ...patch } });
  const options = (patch: Partial<DrawingOptions>) => updateDrawing(drawing.id, { options: { ...look.options, ...patch } });
  const settings = (drawingTab: 'style' | 'text') => useRuntime.setState({ editingDrawing: drawing.id, drawingTab });
  const coloured = !isPosition(type) && type !== 'measure' && type !== 'sticker' && type !== 'gannfan' && type !== 'fibtime';
  const lined = supportsLineStyle(type);

  return (
    <div ref={ref} role="toolbar" aria-label="Selected drawing" style={placement}
      {...handle}
      className={`anim-pop absolute z-20 flex w-max max-w-[calc(100%-1rem)] cursor-grab flex-wrap items-center gap-1 rounded-lg border border-line bg-raised p-1 shadow-xl shadow-black/25 active:cursor-grabbing ${
        placement ? '' : 'right-20 bottom-8'
      }`}>
      <button type="button" data-drag-handle aria-label="Move toolbar (drag, or use the arrow keys)"
        className="flex h-7 w-4 cursor-grab touch-none items-center justify-center text-mute hover:text-ink active:cursor-grabbing">
        <GripVertical {...ICON} />
      </button>
      <span className="pr-1.5 text-xs text-mute select-none">{DRAWING_META[type].label}</span>
      {coloured && (
        <input type="color" aria-label="Colour" data-tip="Colour" className="h-7 w-8 cursor-pointer rounded bg-transparent"
          value={drawing.style.color} onChange={(e) => style({ color: e.target.value })} />
      )}
      {supportsFill(type) && !supportsLevels(type) && (
        <label data-tip="Background colour" className="flex h-8 cursor-pointer items-center gap-0.5 rounded px-1 hover:bg-hover">
          <PaintBucket {...ICON} aria-hidden />
          <input type="color" aria-label="Background colour" className="size-6 cursor-pointer rounded bg-transparent"
            value={look.options.fillColor || drawing.style.color} onChange={(e) => options({ fill: true, fillColor: e.target.value })} />
        </label>
      )}
      {lined && (
        <>
          <select aria-label="Line width" className="field !h-7 !w-auto" value={drawing.style.width}
            onChange={(e) => style({ width: Number(e.target.value) as DrawingStyle['width'] })}>
            {[1, 2, 3, 4].map((w) => <option key={w} value={w}>{w}px</option>)}
          </select>
          {type !== 'highlighter' && (
            <select aria-label="Line style" className="field !h-7 !w-auto" value={drawing.style.dash}
              onChange={(e) => style({ dash: e.target.value as DrawingStyle['dash'] })}>
              <option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option>
            </select>
          )}
        </>
      )}
      {supportsExtend(type) && (
        <IconButton label="Extend right" active={look.options.extendRight}
          onClick={() => options({ extendRight: !look.options.extendRight })}>
          <MoveHorizontal {...ICON} />
        </IconButton>
      )}
      {supportsMiddleLine(type) && (
        <IconButton label="Middle line" active={look.options.middleLine}
          onClick={() => options({ middleLine: !look.options.middleLine })}>
          <Rows2 {...ICON} />
        </IconButton>
      )}
      {supportsText(type) && (
        <IconButton label="Edit text" onClick={() => settings('text')}><Type {...ICON} /></IconButton>
      )}
      {supportsDrawingAlert(type) && (
        <IconButton label="Add alert on this line"
          onClick={() => useRuntime.setState({ alertDraft: draftAlert({ kind: 'drawing', drawingId: drawing.id, op: 'cross' }) })}>
          <BellPlus {...ICON} />
        </IconButton>
      )}
      <IconButton label="Drawing settings" onClick={() => settings('style')}><Settings2 {...ICON} /></IconButton>
      <IconButton label={drawing.locked ? 'Unlock' : 'Lock'} active={drawing.locked}
        onClick={() => updateDrawing(drawing.id, { locked: !drawing.locked })}>
        {drawing.locked ? <Lock {...ICON} /> : <LockOpen {...ICON} />}
      </IconButton>
      <IconButton label="Duplicate" onClick={() => cloneDrawing(drawing.id)}><Copy {...ICON} /></IconButton>
      <IconButton label="Delete drawing" onClick={() => removeDrawing(drawing.id)}><Trash2 {...ICON} /></IconButton>
    </div>
  );
}
