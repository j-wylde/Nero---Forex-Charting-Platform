'use client';

import { ChevronRight, Eye, EyeOff, Lock, LockOpen, Magnet, PencilLine, Ruler, Star, Trash2, ZoomIn } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import {
  CURSOR_LABELS, CURSOR_MODES, DRAWING_META, STICKERS, TOOL_SHORTCUTS, toolDefaults,
  type CursorMode, type DrawingType, type FavoriteTool,
} from '@/lib/drawings/model';
import { useRuntime } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';
import { CURSOR_ICONS, TOOL_ICONS } from '@/components/icons/ToolIcons';
import { useScrollFade } from '@/components/ui/useScrollFade';
import { IconButton } from '@/components/ui/IconButton';
import { Menu, MenuLabel } from '@/components/ui/Menu';

interface Group {
  label: string;
  sections: Array<{ title: string; tools: DrawingType[] }>;
}

const GROUPS: Group[] = [
  {
    label: 'Lines',
    sections: [
      { title: 'Lines', tools: ['trend', 'ray', 'info', 'extended', 'angle', 'hline', 'hray', 'vline', 'cross', 'arrow'] },
      { title: 'Channels', tools: ['channel'] },
    ],
  },
  {
    label: 'Fibonacci',
    sections: [
      { title: 'Fibonacci', tools: ['fib', 'fibext', 'fibchannel', 'fibtime'] },
      { title: 'Gann', tools: ['gannfan'] },
    ],
  },
  {
    label: 'Patterns',
    sections: [
      { title: 'Chart patterns', tools: ['xabcd', 'abcd', 'headshoulders'] },
      { title: 'Elliott waves', tools: ['elliott', 'correction'] },
    ],
  },
  {
    label: 'Positions',
    sections: [
      { title: 'Positions', tools: ['long', 'short'] },
      { title: 'Measure', tools: ['measure', 'pricerange', 'daterange'] },
    ],
  },
  {
    label: 'Shapes',
    sections: [
      { title: 'Brushes', tools: ['brush', 'highlighter'] },
      { title: 'Shapes', tools: ['rect', 'circle', 'ellipse', 'triangle', 'path'] },
    ],
  },
  { label: 'Text', sections: [{ title: 'Annotation', tools: ['text', 'callout', 'pricelabel', 'arrowup', 'arrowdown', 'flag'] }] },
];

/** Size of a button in the left toolbar, and of its icon. Shorter screens get tighter rows. */
const BUTTON = '!h-10 !min-w-10 [@media(max-height:860px)]:md:!h-[34px]';
const LUCIDE = { size: 22, strokeWidth: 1.5 };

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
        <IconButton label="Remove objects" active={open} onClick={toggle} tipSide="right" className={BUTTON}><Trash2 {...LUCIDE} /></IconButton>
      )}>
      {(close) => {
        const item = (what: 'drawings' | 'indicators' | 'both', text: string, enabled: boolean) => (
          <button type="button" disabled={!enabled} onClick={() => { removeObjects(what); close(); }}
            className="touch-target flex w-full items-center px-3 py-2 text-left enabled:hover:bg-hover disabled:opacity-40">
            {text}
          </button>
        );
        return (
          <>
            {item('drawings', `Remove ${plural(drawings, 'drawing')}`, drawings > 0)}
            {item('indicators', `Remove ${plural(indicators, 'indicator')}`, indicators > 0)}
            {item('both', `Remove ${plural(drawings, 'drawing')} & ${plural(indicators, 'indicator')}`, drawings > 0 && indicators > 0)}
            <div role="separator" className="my-1 border-t border-line" />
            <label className="touch-target flex cursor-pointer items-center justify-between gap-3 px-3 py-2 hover:bg-hover">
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

interface RowProps {
  id: FavoriteTool;
  label: string;
  Icon: (props: { size?: number }) => ReactNode;
  active: boolean;
  shortcut?: string;
  onPick: () => void;
}

/** One entry of a flyout: picks it, shows its shortcut and stars it. */
function ToolRow({ id, label, Icon, active, shortcut, onPick }: RowProps) {
  const starred = useWorkspace((s) => s.favoriteTools.includes(id));

  return (
    <div className={`group flex items-center pr-1.5 hover:bg-hover ${active ? 'bg-accent-soft text-accent' : ''}`}>
      <button type="button" aria-label={label} aria-current={active || undefined} onClick={onPick}
        className="touch-target flex min-w-0 flex-1 items-center gap-2.5 py-1 pr-2 pl-2.5 text-left text-sm">
        <Icon size={28} />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {shortcut && <kbd aria-hidden className="font-sans text-[11px] whitespace-nowrap text-mute">Alt + {shortcut}</kbd>}
      </button>
      <button type="button" aria-pressed={starred} onClick={() => useWorkspace.getState().toggleFavoriteTool(id)}
        aria-label={`${starred ? 'Remove' : 'Add'} ${label} ${starred ? 'from' : 'to'} favourites`}
        data-tip={starred ? 'Remove from favourites' : 'Add to favourites'}
        className={`touch-target grid size-7 shrink-0 place-items-center rounded transition-transform active:scale-90 ${starred ? 'text-accent' : 'text-mute opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100'}`}>
        <Star size={17} strokeWidth={1.5} className={starred ? 'fill-current' : ''} />
      </button>
    </div>
  );
}

/** The arrow beside a toolbar button, which opens its flyout. */
function FlyoutArrow({ label, open, toggle }: { label: string; open: boolean; toggle: () => void }) {
  return (
    <button type="button" aria-label={label} data-tip={label} data-tip-side="right" aria-expanded={open} onClick={toggle}
      className={`flex h-10 w-6 items-center justify-center rounded text-mute transition-colors hover:bg-hover hover:text-ink md:absolute md:inset-y-0 md:-right-1.5 md:h-auto md:w-3 ${open ? 'bg-hover text-ink' : ''}`}>
      <ChevronRight size={11} strokeWidth={3} aria-hidden className={`transition-transform ${open ? 'rotate-180' : ''}`} />
    </button>
  );
}

/**
 * A family of tools: the button draws with the one used last, and the arrow
 * beside it lists them all.
 */
function ToolGroup({ label, sections }: Group) {
  const tools = sections.flatMap((s) => s.tools);
  const tool = useWorkspace((s) => s.tool);
  const [last, setLast] = useState(tools[0]);
  const { setTool } = useWorkspace.getState();
  const active = tools.includes(tool as DrawingType);
  const current = active ? (tool as DrawingType) : last;
  const Icon = TOOL_ICONS[current];
  const name = DRAWING_META[current].label;
  // A keyboard shortcut also counts as using a tool.
  useEffect(() => {
    if (active) setLast(tool as DrawingType);
  }, [active, tool]);

  return (
    <div className="flex shrink-0 items-center md:relative">
      <IconButton label={`Draw: ${name.toLowerCase()}`} active={active} tipSide="right"
        onClick={() => setTool(active ? null : current)} className={BUTTON}>
        <Icon />
      </IconButton>
      <Menu placement="right" width={300}
        trigger={(open, toggle) => <FlyoutArrow label={`${label} tools`} open={open} toggle={toggle} />}>
        {(close) => sections.map((section, i) => (
          <div key={section.title} className={i ? 'mt-1 border-t border-line pt-1' : ''}>
            <MenuLabel>{section.title.toUpperCase()}</MenuLabel>
            {section.tools.map((t) => (
              <ToolRow key={t} id={t} label={DRAWING_META[t].label} Icon={TOOL_ICONS[t]} active={tool === t}
                shortcut={TOOL_SHORTCUTS[t]} onPick={() => { setLast(t); setTool(t); close(); }} />
            ))}
          </div>
        ))}
      </Menu>
    </div>
  );
}

/** Pictures that can be stamped on the chart. */
function Stickers() {
  const active = useWorkspace((s) => s.tool === 'sticker');
  const chosen = useWorkspace((s) => toolDefaults('sticker', s.toolStyles).options.sticker);
  const pick = (sticker: string) => {
    const { toolStyles, setTool } = useWorkspace.getState();
    const look = toolDefaults('sticker', toolStyles);
    useWorkspace.setState({ toolStyles: { ...toolStyles, sticker: { ...look, options: { ...look.options, sticker } } } });
    setTool('sticker');
  };
  const Icon = TOOL_ICONS.sticker;

  return (
    <Menu placement="right" width={260}
      trigger={(open, toggle) => (
        <IconButton label="Icons and stickers" active={open || active} tipSide="right" className={BUTTON}
          onClick={() => (active ? useWorkspace.getState().setTool(null) : toggle())}>
          <Icon />
        </IconButton>
      )}>
      {(close) => (
        <>
          <MenuLabel>ICONS</MenuLabel>
          <div className="grid grid-cols-6 gap-1 px-2 pb-1">
            {STICKERS.map((sticker) => (
              <button key={sticker} type="button" aria-label={`Sticker ${sticker}`} aria-pressed={active && chosen === sticker}
                onClick={() => { pick(sticker); close(); }}
                className={`touch-target grid size-9 place-items-center rounded text-xl transition-transform hover:scale-110 hover:bg-hover ${chosen === sticker ? 'bg-accent-soft' : ''}`}>
                {sticker}
              </button>
            ))}
          </div>
        </>
      )}
    </Menu>
  );
}

const Divider = () => <span aria-hidden className="mx-1 h-6 w-px shrink-0 bg-line md:mx-0 md:my-0.5 md:h-px md:w-7" />;

export function DrawingToolbar() {
  const tool = useWorkspace((s) => s.tool);
  const magnet = useWorkspace((s) => s.magnet);
  const cursor = useWorkspace((s) => s.cursor);
  const stay = useWorkspace((s) => s.stayInDrawing);
  const locked = useWorkspace((s) => s.lockDrawings);
  const favoriteBar = useWorkspace((s) => s.favoriteBar);
  const favorites = useWorkspace((s) => s.favoriteTools.length);
  const hidden = useRuntime((s) => s.hideDrawings);
  const zooming = useRuntime((s) => s.zooming);
  const { setTool, setCursor, toggleMagnet, select, setFavoriteBar, notify } = useWorkspace.getState();
  const CursorIcon = CURSOR_ICONS[cursor];

  const bar = useScrollFade<HTMLElement>();

  return (
    <nav ref={bar} aria-label="Drawing tools" className="scroll-fade flex shrink-0 items-center gap-0.5 overflow-auto bg-panel p-1 md:![mask-image:none] md:w-[52px] md:flex-col md:py-1.5">
      <Menu placement="right" width={250}
        trigger={(open, toggle) => (
          <IconButton label="Cursor" active={open || (!tool && !zooming)} tipSide="right" className={BUTTON}
            onClick={() => {
              if (tool || zooming) {
                setTool(null);
                useRuntime.setState({ zooming: false });
              } else toggle();
            }}>
            <CursorIcon />
          </IconButton>
        )}>
        {(close) => (
          <>
            <MenuLabel>CURSOR</MenuLabel>
            {CURSOR_MODES.map((mode: CursorMode) => (
              <ToolRow key={mode} id={`cursor:${mode}`} label={CURSOR_LABELS[mode]} Icon={CURSOR_ICONS[mode]} active={cursor === mode}
                onPick={() => { setCursor(mode); useRuntime.setState({ zooming: false }); close(); }} />
            ))}
            <p className="mt-1 border-t border-line px-3 pt-2 pb-1 text-[11px] text-mute">Hold Shift and click to measure. Right-click the chart for more actions.</p>
          </>
        )}
      </Menu>
      {GROUPS.map((group) => <ToolGroup key={group.label} {...group} />)}
      <Stickers />
      <Divider />
      <IconButton label="Quick measure (Shift + click)" active={tool === 'measure'} tipSide="right" className={BUTTON}
        onClick={() => setTool(tool === 'measure' ? null : 'measure')}>
        <Ruler {...LUCIDE} />
      </IconButton>
      <IconButton label="Zoom in: drag across the bars" active={zooming} tipSide="right" className={BUTTON}
        onClick={() => { setTool(null); useRuntime.setState({ zooming: !zooming }); }}>
        <ZoomIn {...LUCIDE} />
      </IconButton>
      <Divider />
      <IconButton label="Magnet: snap to open, high, low, close" active={magnet} onClick={toggleMagnet} tipSide="right" className={BUTTON}><Magnet {...LUCIDE} /></IconButton>
      <IconButton label="Stay in drawing mode" active={stay} tipSide="right" className={BUTTON}
        onClick={() => useWorkspace.setState({ stayInDrawing: !stay })}>
        <PencilLine {...LUCIDE} />
      </IconButton>
      <IconButton label={locked ? 'Unlock all drawings' : 'Lock all drawings'} active={locked} tipSide="right" className={BUTTON}
        onClick={() => useWorkspace.setState({ lockDrawings: !locked })}>
        {locked ? <Lock {...LUCIDE} /> : <LockOpen {...LUCIDE} />}
      </IconButton>
      <IconButton label={hidden ? 'Show all drawings' : 'Hide all drawings'} active={hidden} tipSide="right" className={BUTTON}
        onClick={() => { select(null); useRuntime.setState({ hideDrawings: !hidden }); }}>
        {hidden ? <EyeOff {...LUCIDE} /> : <Eye {...LUCIDE} />}
      </IconButton>
      <RemoveMenu />
      <Divider />
      <IconButton label="Favourite tools toolbar" active={favoriteBar && favorites > 0} tipSide="right" className={BUTTON}
        onClick={() => {
          if (!favorites) return notify('Star a tool in a tool menu to put it on the favourites toolbar.');
          setFavoriteBar(!favoriteBar);
        }}>
        <Star {...LUCIDE} />
      </IconButton>
    </nav>
  );
}
