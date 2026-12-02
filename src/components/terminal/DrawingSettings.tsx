'use client';

import { ChevronDown, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  appearance, DRAWING_META, factoryDefaults, factoryLevels, isPosition, MAX_TEXT, PATTERN_LABELS, STICKERS,
  supportsExtend, supportsFill, supportsLevels, supportsLineStyle, supportsMiddleLine, supportsText, TEXT_SIZES,
  type Anchor, type Dash, type Drawing, type DrawingOptions, type DrawingStyle, type HAlign, type Level,
  type TextStyle, type VAlign,
} from '@/lib/drawings/model';
import { findSymbol } from '@/lib/market/symbols';
import { useRuntime } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';
import { Dialog } from '@/components/ui/Dialog';
import { ColorOpacityField } from '@/components/ui/ColorPicker';
import { Row, Select, Toggle } from '@/components/ui/Fields';
import { IconButton } from '@/components/ui/IconButton';
import { Menu } from '@/components/ui/Menu';
import { VisibilityTab } from './VisibilityTab';

const DASHES: Array<{ value: Dash; label: string }> = [
  { value: 'solid', label: 'Solid' }, { value: 'dashed', label: 'Dashed' }, { value: 'dotted', label: 'Dotted' },
];
const H: Array<{ value: HAlign; label: string }> = [
  { value: 'left', label: 'Left' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Right' },
];
const V: Array<{ value: VAlign; label: string }> = [
  { value: 'top', label: 'Top' }, { value: 'middle', label: 'Middle' }, { value: 'bottom', label: 'Bottom' },
];

/** Tools whose text sits in a fixed place, so alignment has no effect. */
const FIXED_TEXT: ReadonlySet<Drawing['type']> = new Set(['callout', 'pricelabel', 'arrowup', 'arrowdown', 'flag', 'triangle']);

type Tab = 'style' | 'text' | 'coordinates' | 'visibility';
const TAB_LABELS: Record<Tab, string> = { style: 'Style', text: 'Text', coordinates: 'Coordinates', visibility: 'Visibility' };

function Levels({ drawing, levels, onChange }: { drawing: Drawing; levels: Level[]; onChange: (levels: Level[]) => void }) {
  const set = (index: number, patch: Partial<Level>) => onChange(levels.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  return (
    <fieldset className="mt-2 border-t border-line pt-2">
      <legend className="sr-only">Levels</legend>
      <div className="mb-1 flex items-center justify-between">
        <span className="text-[11px] font-medium text-mute uppercase">{drawing.type === 'gannfan' ? 'Angles (price ÷ time)' : 'Levels'}</span>
        <span className="flex gap-1">
          <button type="button" className="btn !h-7 text-xs" disabled={levels.length >= 24}
            onClick={() => onChange([...levels, { value: Math.round(((levels.at(-1)?.value ?? 0) + 1) * 1000) / 1000, color: '#4c8dff', on: true }])}>
            Add level
          </button>
          <button type="button" className="btn !h-7 text-xs" onClick={() => onChange(factoryLevels(drawing.type))}>Reset levels</button>
        </span>
      </div>
      <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
        {levels.map((level, i) => (
          <div key={i} className="flex items-center gap-1.5">
            <Toggle label={`Show level ${level.value}`} checked={level.on} onChange={(on) => set(i, { on })} />
            <input type="number" step="any" aria-label={`Level ${i + 1} value`} className="field !h-8 min-w-0" value={level.value}
              onChange={(e) => e.target.value !== '' && Number.isFinite(Number(e.target.value)) && set(i, { value: Number(e.target.value) })} />
            <ColorOpacityField label={`Level ${level.value} colour`} value={level.color} onChange={(color) => set(i, { color })} />
            <IconButton label={`Delete level ${level.value}`} onClick={() => onChange(levels.filter((_, j) => j !== i))}>
              <Trash2 size={14} />
            </IconButton>
          </div>
        ))}
      </div>
    </fieldset>
  );
}

const toInput = (time: number) => new Date(time * 1000).toISOString().slice(0, 16);

/** Exact prices and times of each point, for lining drawings up precisely. */
function Coordinates({ drawing, precision, onChange }: { drawing: Drawing; precision: number; onChange: (points: Anchor[]) => void }) {
  const priced = drawing.type !== 'vline';
  const timed = drawing.type !== 'hline';
  const names = PATTERN_LABELS[drawing.type];
  const set = (index: number, patch: Partial<Anchor>) => onChange(drawing.points.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  return (
    <>
      {drawing.points.map((point, i) => (
        <fieldset key={i} className="flex flex-col gap-1 border-b border-line pb-2 last:border-0">
          <legend className="pt-1 text-[11px] font-medium text-mute uppercase">
            {names?.[i] ? `Point ${names[i]}` : `Point ${i + 1}`}
          </legend>
          {priced && (
            <Row label="Price">
              <input type="number" aria-label={`Point ${i + 1} price`} className="field !h-8 !w-52" step={10 ** -precision}
                key={point.price} defaultValue={point.price.toFixed(precision)}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                onBlur={(e) => {
                  const price = Number(e.target.value);
                  if (e.target.value !== '' && Number.isFinite(price) && price.toFixed(precision) !== point.price.toFixed(precision)) set(i, { price });
                }} />
            </Row>
          )}
          {timed && (
            <Row label="Time (UTC)">
              <input type="datetime-local" aria-label={`Point ${i + 1} time`} className="field !h-8 !w-52"
                key={point.time} defaultValue={toInput(point.time)}
                onBlur={(e) => {
                  const time = Date.parse(`${e.target.value}Z`) / 1000;
                  if (Number.isFinite(time) && e.target.value !== toInput(point.time)) set(i, { time });
                }} />
            </Row>
          )}
        </fieldset>
      ))}
    </>
  );
}

/** Saves this drawing's look under a name; applies and deletes saved ones. */
function Templates({ drawing }: { drawing: Drawing }) {
  const all = useWorkspace((s) => s.drawingTemplates);
  const templates = all.filter((t) => t.type === drawing.type);
  const [name, setName] = useState<string | null>(null);
  const { applyTemplate, deleteTemplate, saveTemplate, notify } = useWorkspace.getState();

  if (name !== null) {
    return (
      <form className="flex min-w-0 flex-1 gap-1" onSubmit={(e) => {
        e.preventDefault();
        if (saveTemplate(drawing.id, name)) setName(null);
      }}>
        <input autoFocus aria-label="Template name" placeholder="Template name" maxLength={40} required className="field min-w-0"
          value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn btn-primary">Save</button>
        <button type="button" className="btn" onClick={() => setName(null)}>Cancel</button>
      </form>
    );
  }
  return (
    <div className="flex min-w-0 items-center gap-1">
      {templates.length > 0 && (
        <Menu width={230}
          trigger={(open, toggle) => (
            <button type="button" className="btn gap-1" aria-expanded={open} onClick={toggle}>
              Templates<ChevronDown size={14} />
            </button>
          )}>
          {(close) => (
            <ul aria-label="Saved templates">
              {templates.map((t) => (
                <li key={t.id} className="flex items-center gap-1 pr-1 hover:bg-hover">
                  <button type="button" aria-label={`Apply template ${t.name}`}
                    className="touch-target flex min-w-0 flex-1 items-center gap-2 py-2 pl-3 text-left"
                    onClick={() => { applyTemplate(drawing.id, t.id); close(); }}>
                    <span aria-hidden className="size-3 shrink-0 rounded-sm" style={{ background: t.style.color }} />
                    <span className="truncate">{t.name}</span>
                  </button>
                  <IconButton label={`Delete template ${t.name}`} className="text-mute hover:!text-down"
                    onClick={() => { deleteTemplate(t.id); notify(`Template “${t.name}” deleted`); }}>
                    <Trash2 size={15} />
                  </IconButton>
                </li>
              ))}
            </ul>
          )}
        </Menu>
      )}
      <button type="button" className="btn" onClick={() => setName('')}>Save as template</button>
    </div>
  );
}

export function DrawingSettings({ id }: { id: string }) {
  const drawing = useWorkspace((s) => s.drawings[s.chart.symbol]?.find((d) => d.id === id));
  const symbol = useWorkspace((s) => s.chart.symbol);
  const initialTab = useRuntime((s) => s.drawingTab);
  const [tab, setTab] = useState<Tab>(initialTab);
  const close = () => useRuntime.setState({ editingDrawing: null });
  // The drawing and its tool's look as they were, for Cancel.
  const [before] = useState(() => ({ drawing, toolStyles: useWorkspace.getState().toolStyles }));
  if (!drawing) return null;

  const { updateDrawing } = useWorkspace.getState();
  const type = drawing.type;
  const look = appearance(drawing);
  const style = (patch: Partial<DrawingStyle>) => updateDrawing(id, { style: { ...drawing.style, ...patch } });
  const options = (patch: Partial<DrawingOptions>) => updateDrawing(id, { options: { ...look.options, ...patch } });
  const text = (patch: Partial<TextStyle>) => updateDrawing(id, { textStyle: { ...look.textStyle, ...patch } });
  const o = look.options;
  const position = isPosition(type);
  const precision = findSymbol(symbol)!.precision;
  const tabs: Tab[] = [
    'style',
    ...(supportsText(type) ? (['text'] as const) : []),
    ...(position || DRAWING_META[type].mode === 'free' || drawing.points.length > 12 ? [] : (['coordinates'] as const)),
    'visibility',
  ];
  const cancel = () => {
    const was = before.drawing;
    if (was && was !== drawing) {
      const { points, style, textStyle, options, text, visibility } = was;
      updateDrawing(id, { points, style, textStyle, options, text, visibility });
      useWorkspace.setState({ toolStyles: before.toolStyles });
    }
    close();
  };
  const shown = tabs.includes(tab) ? tab : 'style';

  const price = (index: number, label: string) => (
    <Row label={label}>
      <input type="number" aria-label={label} className="field !h-8 !w-40" step={10 ** -precision}
        key={drawing.points[index].price} defaultValue={drawing.points[index].price.toFixed(precision)}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        onBlur={(e) => {
          const next = Number(e.target.value);
          const [entry, stop, target] = drawing.points;
          const side = type === 'long' ? 1 : -1;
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

  const textSize = (
    <Row label="Size">
      <Select label="Text size" value={look.textStyle.size} options={TEXT_SIZES.map((s) => ({ value: s, label: `${s}px` }))} onChange={(size) => text({ size })} />
    </Row>
  );

  return (
    <Dialog title={`${DRAWING_META[type].label} settings`} onClose={close} width="max-w-md">
      {tabs.length > 1 && (
        <div role="tablist" className="sticky top-0 z-10 flex gap-1 border-b border-line bg-raised px-3">
          {tabs.map((t) => (
            <button key={t} type="button" role="tab" aria-selected={shown === t} onClick={() => setTab(t)}
              className={`border-b-2 px-3 py-2 transition-colors ${shown === t ? 'border-accent text-accent' : 'border-transparent text-mute hover:text-ink'}`}>
              {TAB_LABELS[t]}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-col gap-1 p-4">
        {shown === 'visibility' ? (
          <VisibilityTab value={drawing.visibility} onChange={(visibility) => updateDrawing(id, { visibility })} />
        ) : shown === 'text' ? (
          <>
            <textarea aria-label="Text" autoFocus data-autofocus rows={4} maxLength={MAX_TEXT} placeholder="Write on this drawing"
              className="field !h-auto resize-y py-1.5" value={drawing.text ?? ''}
              onChange={(e) => updateDrawing(id, { text: e.target.value })} />
            <Row label="Colour">
              <Toggle label="Use line colour" checked={!look.textStyle.color}
                onChange={(follow) => text({ color: follow ? '' : drawing.style.color })} />
              <span className="text-mute">same as line</span>
              <ColorOpacityField label="Text colour" value={look.textStyle.color || drawing.style.color} onChange={(color) => text({ color })} />
            </Row>
            {textSize}
            <Row label="Bold"><Toggle checked={look.textStyle.bold} onChange={(bold) => text({ bold })} /></Row>
            <Row label="Italic"><Toggle checked={look.textStyle.italic} onChange={(italic) => text({ italic })} /></Row>
            {!FIXED_TEXT.has(type) && (
              <>
                <Row label="Horizontal alignment"><Select label="Horizontal alignment" value={look.textStyle.h} options={H} onChange={(h) => text({ h })} /></Row>
                <Row label="Vertical alignment"><Select label="Vertical alignment" value={look.textStyle.v} options={V} onChange={(v) => text({ v })} /></Row>
              </>
            )}
          </>
        ) : shown === 'coordinates' ? (
          <Coordinates drawing={drawing} precision={precision} onChange={(points) => updateDrawing(id, { points })} />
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
            <Row label="Target colour"><ColorOpacityField label="Target colour" value={o.targetColor ?? '#22ab94'} onChange={(targetColor) => options({ targetColor })} /></Row>
            <Row label="Stop colour"><ColorOpacityField label="Stop colour" value={o.stopColor ?? '#f05261'} onChange={(stopColor) => options({ stopColor })} /></Row>
            <Row label="Always show labels"><Toggle checked={Boolean(o.alwaysShowStats)} onChange={(alwaysShowStats) => options({ alwaysShowStats })} /></Row>
          </>
        ) : type === 'sticker' ? (
          <>
            <div role="group" aria-label="Icon" className="grid grid-cols-8 gap-1">
              {STICKERS.map((sticker) => (
                <button key={sticker} type="button" aria-label={`Sticker ${sticker}`} aria-pressed={o.sticker === sticker}
                  onClick={() => options({ sticker })}
                  className={`grid size-10 place-items-center rounded text-xl hover:bg-hover ${o.sticker === sticker ? 'bg-accent-soft' : ''}`}>
                  {sticker}
                </button>
              ))}
            </div>
            {textSize}
          </>
        ) : (
          <>
            {type !== 'gannfan' && type !== 'fibtime' && (
              <Row label={supportsLineStyle(type) ? 'Line colour' : 'Colour'}>
                <ColorOpacityField label="Line colour" value={drawing.style.color} onChange={(color) => style({ color })} />
              </Row>
            )}
            {supportsLineStyle(type) && (
              <>
                <Row label={type === 'highlighter' ? 'Thickness' : 'Line width'}>
                  <Select label="Width" value={drawing.style.width} options={([1, 2, 3, 4] as const).map((w) => ({ value: w, label: `${w}px` }))} onChange={(width) => style({ width })} />
                </Row>
                {type !== 'highlighter' && (
                  <Row label="Line style"><Select label="Style" value={drawing.style.dash} options={DASHES} onChange={(dash) => style({ dash })} /></Row>
                )}
              </>
            )}
            {supportsExtend(type) && (
              <>
                <Row label="Extend left"><Toggle checked={Boolean(o.extendLeft)} onChange={(extendLeft) => options({ extendLeft })} /></Row>
                <Row label="Extend right"><Toggle checked={Boolean(o.extendRight)} onChange={(extendRight) => options({ extendRight })} /></Row>
              </>
            )}
            {supportsFill(type) && (
              <>
                <Row label="Background"><Toggle checked={Boolean(o.fill)} onChange={(fill) => options({ fill })} /></Row>
                {!supportsLevels(type) && (
                  <Row label="Background colour">
                    <ColorOpacityField label="Background colour" value={o.fillColor || drawing.style.color} onChange={(fillColor) => options({ fillColor })}
                      opacity={o.fillOpacity ?? 0.12} onOpacity={(fillOpacity) => options({ fillOpacity })} minOpacity={0.02} />
                  </Row>
                )}
                <Row label="Background opacity">
                  <input type="range" aria-label="Background opacity" min={0.02} max={0.6} step={0.01} value={o.fillOpacity ?? 0.12}
                    onChange={(e) => options({ fillOpacity: Number(e.target.value) })} className="w-40 accent-[var(--accent)]" />
                </Row>
              </>
            )}
            {supportsMiddleLine(type) && (
              <>
                <Row label="Middle line"><Toggle checked={Boolean(o.middleLine)} onChange={(middleLine) => options({ middleLine })} /></Row>
                <Row label="Middle line colour">
                  <ColorOpacityField label="Middle line colour" value={o.middleLineColor || drawing.style.color} onChange={(middleLineColor) => options({ middleLineColor })} />
                </Row>
                <Row label="Middle line style">
                  <Select label="Middle line style" value={o.middleLineDash ?? 'dashed'} options={DASHES} onChange={(middleLineDash) => options({ middleLineDash })} />
                </Row>
              </>
            )}
            {supportsLevels(type) && (
              <>
                {(type === 'fib' || type === 'fibext') && (
                  <Row label="Show prices"><Toggle checked={o.levelPrices !== false} onChange={(levelPrices) => options({ levelPrices })} /></Row>
                )}
                <Levels drawing={drawing} levels={o.levels ?? []} onChange={(levels) => options({ levels })} />
              </>
            )}
          </>
        )}
      </div>
      <footer className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 border-t border-line bg-raised p-3">
        <button type="button" className="btn" onClick={() => {
          const base = factoryDefaults(type);
          updateDrawing(id, { style: base.style, textStyle: base.textStyle, options: base.options, visibility: undefined });
        }}>
          Reset to default
        </button>
        <Templates drawing={drawing} />
        <span className="ml-auto flex gap-2">
          <button type="button" className="btn" onClick={cancel}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={close}>Ok</button>
        </span>
      </footer>
    </Dialog>
  );
}
