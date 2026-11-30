'use client';

import {
  ArrowUpRight, Crosshair, Eye, EyeOff, Magnet, Minus, MousePointer2, MoveUpRight, Rows3, Ruler, SeparatorVertical,
  Slash, Square, Trash2, TrendingDown, TrendingUp, Type, Waypoints, AlignJustify, ChevronRight, type LucideIcon,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { DRAWING_META, type DrawingType } from '@/lib/drawings/model';
import { useRuntime } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';
import { IconButton } from '@/components/ui/IconButton';
import { Menu, MenuItem, MenuLabel } from '@/components/ui/Menu';

const ICONS: Record<DrawingType, LucideIcon> = {
  trend: Slash, ray: MoveUpRight, extended: Waypoints, arrow: ArrowUpRight, hline: Minus, vline: SeparatorVertical,
  channel: Rows3, fib: AlignJustify, rect: Square, long: TrendingUp, short: TrendingDown, measure: Ruler, text: Type,
};

const GROUPS: Array<{ label: string; tools: DrawingType[] }> = [
  { label: 'Lines', tools: ['trend', 'ray', 'extended', 'arrow', 'hline', 'vline'] },
  { label: 'Channels and Fibonacci', tools: ['fib', 'channel'] },
  { label: 'Shapes', tools: ['rect'] },
  { label: 'Positions', tools: ['long', 'short'] },
  { label: 'Measure', tools: ['measure'] },
  { label: 'Text', tools: ['text'] },
];

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

/** The trash button: removes drawings, indicators or both from the selected chart. */
function RemoveMenu() {
  const removeLocked = useWorkspace((s) => s.removeLocked);
  const drawings = useWorkspace((s) => s.drawings[s.chart.symbol]?.filter((d) => s.removeLocked || !d.locked).length ?? 0);
  const indicators = useWorkspace((s) => s.chart.indicators.length + s.chart.scripts.length);
  const { removeObjects } = useWorkspace.getState();

  return (
    <Menu placement="right" width={290}
      trigger={(open, toggle) => (
        <IconButton label="Remove objects" active={open} onClick={toggle}><Trash2 size={17} /></IconButton>
      )}>
      {(close) => {
        const item = (what: 'drawings' | 'indicators' | 'both', text: string, enabled: boolean) => (
          <button type="button" disabled={!enabled} onClick={() => { removeObjects(what); close(); }}
            className="touch-target flex w-full items-center px-3 py-1.5 text-left enabled:hover:bg-hover disabled:opacity-40">
            {text}
          </button>
        );
        return (
          <>
            {item('drawings', `Remove ${plural(drawings, 'drawing')}`, drawings > 0)}
            {item('indicators', `Remove ${plural(indicators, 'indicator')}`, indicators > 0)}
            {item('both', `Remove ${plural(drawings, 'drawing')} & ${plural(indicators, 'indicator')}`, drawings > 0 && indicators > 0)}
            <div role="separator" className="my-1 border-t border-line" />
            <label className="touch-target flex cursor-pointer items-center justify-between gap-3 px-3 py-1.5 hover:bg-hover">
              Always remove locked drawings
              <input type="checkbox" role="switch" className="size-4 accent-(--accent)" checked={removeLocked}
                onChange={(e) => useWorkspace.setState({ removeLocked: e.target.checked })} />
            </label>
          </>
        );
      }}
    </Menu>
  );
}

/**
 * A family of tools: the button draws with the one used last, and the arrow
 * beside it opens the rest.
 */
function ToolGroup({ label, tools }: { label: string; tools: DrawingType[] }) {
  const tool = useWorkspace((s) => s.tool);
  const [last, setLast] = useState(tools[0]);
  const { setTool } = useWorkspace.getState();
  const active = tools.includes(tool as DrawingType);
  const current = active ? (tool as DrawingType) : last;
  const Icon = ICONS[current];
  // A keyboard shortcut also counts as using a tool.
  useEffect(() => {
    if (active) setLast(tool as DrawingType);
  }, [active, tool]);

  return (
    <div className="flex shrink-0 items-center md:relative">
      <IconButton label={`Draw: ${DRAWING_META[current].label.toLowerCase()}`} active={active}
        onClick={() => setTool(active ? null : current)}>
        <Icon size={17} />
      </IconButton>
      <Menu placement="right"
        trigger={(open, toggle) => (
          <button type="button" aria-label={`${label} tools`} title={`${label} tools`} aria-expanded={open} onClick={toggle}
            className={`flex h-8 w-6 items-center justify-center rounded text-mute hover:bg-hover hover:text-ink md:absolute md:inset-y-0 md:-right-1 md:w-2.5 ${open ? 'bg-hover text-ink' : ''}`}>
            <ChevronRight size={10} strokeWidth={3} aria-hidden />
          </button>
        )}>
        {(close) => (
          <>
            <MenuLabel>{label}</MenuLabel>
            {tools.map((t) => {
              const ItemIcon = ICONS[t];
              return (
                <MenuItem key={t} active={tool === t} onClick={() => { setLast(t); setTool(t); close(); }}>
                  <ItemIcon size={16} /> {DRAWING_META[t].label}
                </MenuItem>
              );
            })}
          </>
        )}
      </Menu>
    </div>
  );
}

export function DrawingToolbar() {
  const tool = useWorkspace((s) => s.tool);
  const magnet = useWorkspace((s) => s.magnet);
  const cursor = useWorkspace((s) => s.cursor);
  const hidden = useRuntime((s) => s.hideDrawings);
  const { setTool, setCursor, toggleMagnet, select } = useWorkspace.getState();
  const CursorIcon = cursor === 'cross' ? Crosshair : MousePointer2;

  return (
    <nav aria-label="Drawing tools" className="flex shrink-0 items-center gap-0.5 overflow-auto bg-panel p-1 md:w-11 md:flex-col">
      <Menu placement="right" width={180}
        trigger={(open, toggle) => (
          <IconButton label="Cursor" active={open || !tool} onClick={() => (tool ? setTool(null) : toggle())}><CursorIcon size={17} /></IconButton>
        )}>
        {(close) => (
          <>
            <MenuLabel>Cursor</MenuLabel>
            <MenuItem active={cursor === 'cross'} onClick={() => { setCursor('cross'); close(); }}><Crosshair size={16} /> Crosshair</MenuItem>
            <MenuItem active={cursor === 'arrow'} onClick={() => { setCursor('arrow'); close(); }}><MousePointer2 size={16} /> Arrow</MenuItem>
          </>
        )}
      </Menu>
      {GROUPS.map((group) => {
        const [current] = group.tools;
        const Icon = ICONS[current];
        if (group.tools.length === 1) {
          return (
            <IconButton key={group.label} label={DRAWING_META[current].label} active={tool === current} onClick={() => setTool(current)}>
              <Icon size={17} />
            </IconButton>
          );
        }
        return <ToolGroup key={group.label} label={group.label} tools={group.tools} />;
      })}
      <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-line md:mx-0 md:my-1 md:h-px md:w-5" />
      <IconButton label="Magnet: snap to open, high, low, close" active={magnet} onClick={toggleMagnet}><Magnet size={17} /></IconButton>
      <IconButton label={hidden ? 'Show all drawings' : 'Hide all drawings'} active={hidden}
        onClick={() => { select(null); useRuntime.setState({ hideDrawings: !hidden }); }}>
        {hidden ? <EyeOff size={17} /> : <Eye size={17} />}
      </IconButton>
      <RemoveMenu />
    </nav>
  );
}
