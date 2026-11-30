'use client';

import { useState } from 'react';
import {
  appearance, DRAWING_META, factoryDefaults, isPosition, MAX_TEXT, supportsText, TEXT_SIZES,
  type Dash, type DrawingOptions, type DrawingStyle, type HAlign, type TextStyle, type VAlign,
} from '@/lib/drawings/model';
import { findSymbol } from '@/lib/market/symbols';
import { useRuntime } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';
import { Dialog } from '@/components/ui/Dialog';
import { ColorInput, Row, Select, Toggle } from '@/components/ui/Fields';

const DASHES: Array<{ value: Dash; label: string }> = [
  { value: 'solid', label: 'Solid' }, { value: 'dashed', label: 'Dashed' }, { value: 'dotted', label: 'Dotted' },
];
const H: Array<{ value: HAlign; label: string }> = [
  { value: 'left', label: 'Left' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Right' },
];
const V: Array<{ value: VAlign; label: string }> = [
  { value: 'top', label: 'Top' }, { value: 'middle', label: 'Middle' }, { value: 'bottom', label: 'Bottom' },
];

export function DrawingSettings({ id }: { id: string }) {
  const drawing = useWorkspace((s) => s.drawings[s.chart.symbol]?.find((d) => d.id === id));
  const symbol = useWorkspace((s) => s.chart.symbol);
  const initialTab = useRuntime((s) => s.drawingTab);
  const [tab, setTab] = useState(initialTab);
  const close = () => useRuntime.setState({ editingDrawing: null });
  if (!drawing) return null;

  const { updateDrawing } = useWorkspace.getState();
  const look = appearance(drawing);
  const style = (patch: Partial<DrawingStyle>) => updateDrawing(id, { style: { ...drawing.style, ...patch } });
  const options = (patch: Partial<DrawingOptions>) => updateDrawing(id, { options: { ...look.options, ...patch } });
  const text = (patch: Partial<TextStyle>) => updateDrawing(id, { textStyle: { ...look.textStyle, ...patch } });
  const o = look.options;
  const position = isPosition(drawing.type);
  const textual = supportsText(drawing.type);
  const filled = drawing.type === 'rect' || drawing.type === 'channel';
  const precision = findSymbol(symbol)!.precision;
  const tabs = textual ? (['style', 'text'] as const) : (['style'] as const);
  const shown = textual ? tab : 'style';

  const price = (index: number, label: string) => (
    <Row label={label}>
      <input type="number" aria-label={label} className="field !h-8 !w-40" step={10 ** -precision}
        key={drawing.points[index].price} defaultValue={drawing.points[index].price.toFixed(precision)}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        onBlur={(e) => {
          const next = Number(e.target.value);
          const [entry, stop, target] = drawing.points;
          const side = drawing.type === 'long' ? 1 : -1;
          const prices = [entry.price, stop.price, target.price];
          prices[index] = next;
          // Stop and target must stay on their own side of the entry.
          if (next > 0 && (prices[0] - prices[1]) * side > 0 && (prices[2] - prices[0]) * side > 0) {
            if (next.toFixed(precision) !== drawing.points[index].price.toFixed(precision)) {
              updateDrawing(id, { points: drawing.points.map((p, i) => (i === index ? { ...p, price: next } : p)) });
            }
          } else e.target.value = drawing.points[index].price.toFixed(precision);
        }} />
    </Row>
  );

  return (
    <Dialog title={`${DRAWING_META[drawing.type].label} settings`} onClose={close} width="max-w-md">
      {tabs.length > 1 && (
        <div role="tablist" className="flex gap-1 border-b border-line px-3">
          {tabs.map((t) => (
            <button key={t} type="button" role="tab" aria-selected={shown === t} onClick={() => setTab(t)}
              className={`border-b-2 px-3 py-2 capitalize ${shown === t ? 'border-accent text-accent' : 'border-transparent text-mute'}`}>
              {t}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-col gap-1 p-4">
        {shown === 'text' ? (
          <>
            <textarea aria-label="Text" autoFocus rows={4} maxLength={MAX_TEXT} placeholder="Write on this drawing"
              className="field !h-auto resize-y py-1.5" value={drawing.text ?? ''}
              onChange={(e) => updateDrawing(id, { text: e.target.value })} />
            <Row label="Colour">
              <Toggle label="Use line colour" checked={!look.textStyle.color}
                onChange={(follow) => text({ color: follow ? '' : drawing.style.color })} />
              <span className="text-mute">same as line</span>
              <ColorInput label="Text colour" value={look.textStyle.color || drawing.style.color} onChange={(color) => text({ color })} />
            </Row>
            <Row label="Size">
              <Select label="Text size" value={look.textStyle.size} options={TEXT_SIZES.map((s) => ({ value: s, label: `${s}px` }))} onChange={(size) => text({ size })} />
            </Row>
            <Row label="Bold"><Toggle checked={look.textStyle.bold} onChange={(bold) => text({ bold })} /></Row>
            <Row label="Italic"><Toggle checked={look.textStyle.italic} onChange={(italic) => text({ italic })} /></Row>
            <Row label="Horizontal alignment"><Select label="Horizontal alignment" value={look.textStyle.h} options={H} onChange={(h) => text({ h })} /></Row>
            <Row label="Vertical alignment"><Select label="Vertical alignment" value={look.textStyle.v} options={V} onChange={(v) => text({ v })} /></Row>
          </>
        ) : position ? (
          <>
            {price(0, 'Entry price')}
            {price(2, 'Target price')}
            {price(1, 'Stop price')}
            <Row label="Account size">
              <input type="number" min={0} aria-label="Account size" className="field !h-8 !w-40" value={o.accountSize ?? 0}
                onChange={(e) => options({ accountSize: Math.max(0, Number(e.target.value)) })} />
            </Row>
            <Row label="Risk per trade (%)">
              <input type="number" min={0} max={100} step={0.1} aria-label="Risk percent" className="field !h-8 !w-40" value={o.riskPercent ?? 0}
                onChange={(e) => options({ riskPercent: Math.min(100, Math.max(0, Number(e.target.value))) })} />
            </Row>
            <p className="text-[11px] text-mute">Quantity is risk amount ÷ stop distance, in the market’s quote currency. Convert it if your account uses another currency.</p>
            <Row label="Target colour"><ColorInput label="Target colour" value={o.targetColor ?? '#22ab94'} onChange={(targetColor) => options({ targetColor })} /></Row>
            <Row label="Stop colour"><ColorInput label="Stop colour" value={o.stopColor ?? '#f05261'} onChange={(stopColor) => options({ stopColor })} /></Row>
            <Row label="Always show labels"><Toggle checked={Boolean(o.alwaysShowStats)} onChange={(alwaysShowStats) => options({ alwaysShowStats })} /></Row>
          </>
        ) : (
          <>
            <Row label={drawing.type === 'text' ? 'Colour' : 'Line colour'}>
              <ColorInput label="Line colour" value={drawing.style.color} onChange={(color) => style({ color })} />
            </Row>
            {drawing.type !== 'text' && drawing.type !== 'measure' && (
              <>
                <Row label="Line width">
                  <Select label="Width" value={drawing.style.width} options={([1, 2, 3, 4] as const).map((w) => ({ value: w, label: `${w}px` }))} onChange={(width) => style({ width })} />
                </Row>
                <Row label="Line style"><Select label="Style" value={drawing.style.dash} options={DASHES} onChange={(dash) => style({ dash })} /></Row>
              </>
            )}
            {filled && (
              <>
                <Row label="Background"><Toggle checked={Boolean(o.fill)} onChange={(fill) => options({ fill })} /></Row>
                <Row label="Background colour">
                  <ColorInput label="Background colour" value={o.fillColor || drawing.style.color} onChange={(fillColor) => options({ fillColor })} />
                </Row>
                <Row label="Background opacity">
                  <input type="range" aria-label="Background opacity" min={0.02} max={0.6} step={0.02} value={o.fillOpacity ?? 0.12}
                    onChange={(e) => options({ fillOpacity: Number(e.target.value) })} className="w-40 accent-[var(--accent)]" />
                </Row>
                <Row label="Middle line"><Toggle checked={Boolean(o.middleLine)} onChange={(middleLine) => options({ middleLine })} /></Row>
                <Row label="Middle line colour">
                  <ColorInput label="Middle line colour" value={o.middleLineColor || drawing.style.color} onChange={(middleLineColor) => options({ middleLineColor })} />
                </Row>
                <Row label="Middle line style">
                  <Select label="Middle line style" value={o.middleLineDash ?? 'dashed'} options={DASHES} onChange={(middleLineDash) => options({ middleLineDash })} />
                </Row>
              </>
            )}
          </>
        )}
      </div>
      <footer className="flex justify-between gap-2 border-t border-line p-3">
        <button type="button" className="btn" onClick={() => {
          const base = factoryDefaults(drawing.type);
          updateDrawing(id, { style: base.style, textStyle: base.textStyle, options: base.options });
        }}>
          Reset to default
        </button>
        <button type="button" className="btn btn-primary" onClick={close}>Done</button>
      </footer>
    </Dialog>
  );
}
