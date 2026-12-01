'use client';

import {
  ArrowDownToLine, ArrowUpToLine, CandlestickChart, CodeXml, CopyPlus, Eye, EyeOff, Lock, LockOpen, Settings2, Trash2, Waves,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { formatPrice } from '@/chart/format';
import { TOOL_ICONS } from '@/components/icons/ToolIcons';
import { IconButton } from '@/components/ui/IconButton';
import { Menu, MenuItem } from '@/components/ui/Menu';
import { DRAWING_META, type Drawing } from '@/lib/drawings/model';
import { visibleOn } from '@/lib/drawings/visibility';
import { getIndicator, instanceLabel } from '@/lib/indicators/registry';
import { SOURCE_NAMES } from '@/lib/market/symbols';
import { requireTimeframe, timeframeLabel } from '@/lib/market/timeframes';
import { declaredOverlay } from '@/lib/script/model';
import { useMarket } from '@/store/markets';
import { useRuntime } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';

const NO_DRAWINGS: Drawing[] = [];
const ICON = { size: 16, strokeWidth: 1.6 };

interface RowProps {
  id: string;
  icon: ReactNode;
  name: string;
  detail?: string;
  title?: string;
  selected: boolean;
  /** Greyed: switched off, or not shown on this interval. */
  muted?: boolean;
  note?: string;
  onSelect: () => void;
  onOpen: () => void;
  hidden?: boolean;
  onHidden?: () => void;
  locked?: boolean;
  onLocked?: () => void;
  onRemove: () => void;
}

/** One object: click selects it, double click opens its settings. */
function Row(p: RowProps) {
  return (
    <li data-object={p.id} className={`group flex items-center gap-0.5 rounded-md pr-1 ${p.selected ? 'bg-accent-soft' : 'hover:bg-hover'}`}>
      <button type="button" aria-pressed={p.selected} onClick={p.onSelect} onDoubleClick={p.onOpen} data-tip={p.title}
        className={`touch-target flex min-w-0 flex-1 items-center gap-2.5 py-1.5 pl-2 text-left ${p.muted ? 'text-mute' : ''}`}>
        <span aria-hidden className="flex w-5 shrink-0 justify-center">{p.icon}</span>
        <span className="min-w-0 truncate">
          {p.name}
          {p.detail && <span className="text-mute"> {p.detail}</span>}
        </span>
        {p.note && <span className="shrink-0 rounded border border-line px-1 text-[10px] text-mute">{p.note}</span>}
      </button>
      {/* Takes no room until the row is pointed at or the button has the keyboard. */}
      <IconButton label={`Settings for ${p.name}`} onClick={p.onOpen}
        className="w-0 !min-w-0 overflow-hidden !px-0 opacity-0 group-hover:w-8 group-hover:opacity-100 focus-visible:w-8 focus-visible:opacity-100 pointer-coarse:w-8 pointer-coarse:opacity-100">
        <Settings2 {...ICON} />
      </IconButton>
      {p.onLocked && (
        <IconButton label={`${p.locked ? 'Unlock' : 'Lock'} ${p.name}`} onClick={p.onLocked}
          className={p.locked ? 'text-accent' : 'text-mute'}>
          {p.locked ? <Lock {...ICON} /> : <LockOpen {...ICON} />}
        </IconButton>
      )}
      {p.onHidden && (
        <IconButton label={`${p.hidden ? 'Show' : 'Hide'} ${p.name}`} onClick={p.onHidden} className={p.hidden ? 'text-accent' : 'text-mute'}>
          {p.hidden ? <EyeOff {...ICON} /> : <Eye {...ICON} />}
        </IconButton>
      )}
      <IconButton label={`Remove ${p.name}`} onClick={p.onRemove} className="text-mute hover:!text-down">
        <Trash2 {...ICON} />
      </IconButton>
    </li>
  );
}

/** Everything on the selected chart: indicators, scripts, the price series and drawings. */
export function ObjectTree() {
  const { symbol, timeframe, chartType, indicators, scripts } = useWorkspace((s) => s.chart);
  const drawings = useWorkspace((s) => s.drawings[s.chart.symbol]) ?? NO_DRAWINGS;
  const selected = useWorkspace((s) => s.selectedDrawing);
  const library = useWorkspace((s) => s.scripts);
  const hideAll = useRuntime((s) => s.hideDrawings);
  const market = useMarket(symbol);
  // Indicators are selected here only; drawings are selected on the chart too.
  const [picked, setPicked] = useState<string | null>(null);
  const study = selected ? null : picked;
  const w = useWorkspace.getState();
  const drawing = drawings.find((d) => d.id === selected);
  const indicator = indicators.find((i) => i.uid === study);

  const pick = (uid: string) => {
    w.select(null);
    setPicked(uid);
  };

  const studies = [
    ...indicators.map((i) => {
      const name = instanceLabel(i);
      return {
        overlay: getIndicator(i.type)?.pane !== 'separate',
        row: (
          <Row key={i.uid} id={i.uid} name={name} icon={<Waves {...ICON} />} selected={study === i.uid} muted={i.hidden}
            onSelect={() => pick(i.uid)} onOpen={() => useRuntime.setState({ editingIndicator: i.uid })}
            hidden={i.hidden} onHidden={() => w.updateIndicator(i.uid, { hidden: !i.hidden })}
            onRemove={() => w.removeIndicator(i.uid)} />
        ),
      };
    }),
    ...scripts.map((i) => {
      const script = library.find((s) => s.id === i.scriptId);
      const name = script?.name ?? 'Missing script';
      return {
        overlay: script ? declaredOverlay(script.source) : true,
        row: (
          <Row key={i.uid} id={i.uid} name={name} icon={<CodeXml {...ICON} />} selected={study === i.uid} muted={i.hidden}
            onSelect={() => pick(i.uid)} onOpen={() => useRuntime.setState({ editingScript: i.uid })}
            hidden={i.hidden} onHidden={() => w.updateScriptInstance(i.uid, { hidden: !i.hidden })}
            onRemove={() => w.removeScriptInstance(i.uid)} />
        ),
      };
    }),
  ];
  const over = studies.filter((s) => s.overlay);
  const below = studies.filter((s) => !s.overlay);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div role="toolbar" aria-label="Object actions" className="flex shrink-0 items-center gap-1 border-b border-line px-2 py-1">
        <IconButton label="Clone the selected object" disabled={!drawing && !indicator}
          onClick={() => (drawing ? w.cloneDrawing(drawing.id) : indicator && w.cloneIndicator(indicator.uid))}>
          <CopyPlus size={18} strokeWidth={1.6} />
        </IconButton>
        <IconButton label="Bring drawing to front" disabled={!drawing || drawings.at(-1)?.id === drawing.id}
          onClick={() => drawing && w.reorderDrawing(drawing.id, 'front')}>
          <ArrowUpToLine size={18} strokeWidth={1.6} />
        </IconButton>
        <IconButton label="Send drawing to back" disabled={!drawing || drawings[0]?.id === drawing.id}
          onClick={() => drawing && w.reorderDrawing(drawing.id, 'back')}>
          <ArrowDownToLine size={18} strokeWidth={1.6} />
        </IconButton>
        <IconButton label={hideAll ? 'Show all drawings' : 'Hide all drawings'} active={hideAll} disabled={!drawings.length && !hideAll}
          onClick={() => { w.select(null); useRuntime.setState({ hideDrawings: !hideAll }); }}>
          {hideAll ? <EyeOff size={18} strokeWidth={1.6} /> : <Eye size={18} strokeWidth={1.6} />}
        </IconButton>
        <span className="flex-1" />
        <Menu width={230}
          trigger={(open, toggle) => (
            <IconButton label="Remove objects from this chart" aria-expanded={open} onClick={toggle}
              disabled={!drawings.length && !studies.length}>
              <Trash2 size={18} strokeWidth={1.6} />
            </IconButton>
          )}>
          {(close) => (
            <>
              <MenuItem onClick={() => { w.removeObjects('drawings'); close(); }}>Remove all drawings</MenuItem>
              <MenuItem onClick={() => { w.removeObjects('indicators'); close(); }}>Remove all indicators</MenuItem>
              <MenuItem onClick={() => { w.removeObjects('both'); close(); }}>Remove everything</MenuItem>
            </>
          )}
        </Menu>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-1.5 text-[13px]">
        <ul aria-label="Chart objects">
          {over.map((s) => s.row)}
          <li className="flex items-center rounded-md pr-1 hover:bg-hover">
            <button type="button" aria-label={`Chart settings for ${market.ticker}`} onClick={() => useRuntime.getState().open('settings')}
              className="touch-target flex min-w-0 flex-1 items-center gap-2.5 py-1.5 pl-2 text-left font-semibold">
              <span aria-hidden className="flex w-5 shrink-0 justify-center"><CandlestickChart {...ICON} /></span>
              <span className="truncate">{market.ticker} · {SOURCE_NAMES[market.source]}, {timeframeLabel(timeframe)}</span>
            </button>
          </li>
          {drawings.map((d) => {
            const Icon = TOOL_ICONS[d.type];
            const here = visibleOn(d.visibility, requireTimeframe(timeframe), chartType);
            const name = DRAWING_META[d.type].label;
            return (
              <Row key={d.id} id={d.id} name={name} icon={<span style={{ color: d.style.color }}><Icon size={19} /></span>}
                detail={d.type === 'text' ? d.text : formatPrice(d.points[0].price, market.precision)}
                title={`${name} at ${formatPrice(d.points[0].price, market.precision)}`}
                selected={d.id === selected} muted={d.hidden || hideAll || !here}
                note={here ? undefined : 'Not on this interval'}
                onSelect={() => { setPicked(null); w.select(d.id); }}
                onOpen={() => useRuntime.setState({ editingDrawing: d.id, drawingTab: d.type === 'text' ? 'text' : 'style' })}
                hidden={d.hidden} onHidden={() => { w.updateDrawing(d.id, { hidden: !d.hidden }); if (!d.hidden && d.id === selected) w.select(null); }}
                locked={d.locked} onLocked={() => w.updateDrawing(d.id, { locked: !d.locked })}
                onRemove={() => w.removeDrawing(d.id)} />
            );
          })}
        </ul>
        {below.length > 0 && (
          <ul aria-label="Indicators in their own panes" className="mt-1.5 border-t border-line pt-1.5">{below.map((s) => s.row)}</ul>
        )}
        {!drawings.length && !studies.length && (
          <p className="px-2 py-3 text-mute">Nothing added yet. Pick a drawing tool, or add an indicator, and it appears here.</p>
        )}
      </div>
    </div>
  );
}
