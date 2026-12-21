'use client';

import { GripVertical, PanelBottomOpen, PanelTop } from 'lucide-react';
import { useRef, useState, type PointerEvent } from 'react';
import { CURSOR_LABELS, DRAWING_META, type CursorMode, type DrawingType, type FavoriteTool } from '@/lib/drawings/model';
import { useWorkspace } from '@/store/workspace';
import { CURSOR_ICONS, TOOL_ICONS } from '@/components/icons/ToolIcons';
import { IconButton } from '@/components/ui/IconButton';
import { useDraggable } from '@/components/ui/useDraggable';
import { safeStorage } from '@/store/storage';

/** Pointer movement before a press becomes a drag, so an ordinary click still selects the tool. */
const DRAG_THRESHOLD = 5;
const STORAGE_KEY = 'forexcharts.favoriteToolbar';
const topBar = () => document.getElementById('topbar');
/** Whether a point is inside the top bar, where the toolbar can be dropped to dock. */
const overTopBar = (y: number) => { const r = topBar()?.getBoundingClientRect(); return !!r && y <= r.bottom; };

function FavoriteButton({ id, index, count, dragging }: { id: FavoriteTool; index: number; count: number; dragging: boolean }) {
  const pointer = id.startsWith('cursor:') ? (id.slice('cursor:'.length) as CursorMode) : null;
  const drawing = pointer ? null : (id as DrawingType);
  const active = useWorkspace((s) => (pointer ? !s.tool && s.cursor === pointer : s.tool === drawing));
  const Icon = pointer ? CURSOR_ICONS[pointer] : TOOL_ICONS[drawing!];
  const label = pointer ? CURSOR_LABELS[pointer] : DRAWING_META[drawing!].label;

  return (
    <IconButton label={`Favourite tool: ${label}`} active={active} className="!h-9 !min-w-9 !cursor-pointer data-[dragging]:!cursor-grabbing data-[dragging]:bg-hover data-[dragging]:ring-1 data-[dragging]:ring-accent"
      data-favorite-tool={id} data-dragging={dragging ? '' : undefined}
      data-tip={count > 1 ? `${label} · drag to reorder` : label}
      onKeyDown={(e) => {
        // The keyboard equivalent of dragging: Alt with an arrow key moves the tool one place.
        if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
        e.preventDefault();
        useWorkspace.getState().moveFavoriteTool(id, index + (e.key === 'ArrowLeft' ? -1 : 1));
        // The button is re-created in its new place, so focus follows it.
        requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-favorite-tool="${id}"]`)?.focus());
      }}
      onClick={() => {
        const { setCursor, setTool } = useWorkspace.getState();
        if (pointer) setCursor(pointer);
        else setTool(active ? null : drawing);
      }}>
      <Icon size={26} />
    </IconButton>
  );
}

/** The row of starred tools. Pressing one and sliding sideways moves it along the bar. */
function Row() {
  const favorites = useWorkspace((s) => s.favoriteTools);
  // The pointer is held by the row itself, which stays put while the buttons change places.
  const press = useRef<{ id: FavoriteTool; x: number; moved: boolean } | null>(null);
  const [dragged, setDragged] = useState<FavoriteTool | null>(null);

  const slotAt = (x: number, row: HTMLElement) => {
    const buttons = [...row.children] as HTMLElement[];
    const at = buttons.findIndex((b) => { const r = b.getBoundingClientRect(); return x >= r.left && x < r.right; });
    if (at >= 0) return at;
    return x < buttons[0].getBoundingClientRect().left ? 0 : buttons.length - 1;
  };

  return (
    <div className="flex min-w-0 touch-none items-center overflow-x-auto" data-favorite-row
      onPointerDown={(e) => {
        const id = (e.target as HTMLElement).closest<HTMLElement>('[data-favorite-tool]')?.dataset.favoriteTool as FavoriteTool | undefined;
        if (!id || e.button !== 0) return;
        press.current = { id, x: e.clientX, moved: false };
      }}
      onPointerMove={(e) => {
        const p = press.current;
        if (!p || (!p.moved && Math.abs(e.clientX - p.x) < DRAG_THRESHOLD)) return;
        // Held only once it is a drag: capturing at once would redirect the click of a plain press.
        if (!p.moved) e.currentTarget.setPointerCapture(e.pointerId);
        p.moved = true;
        setDragged(p.id);
        const to = slotAt(e.clientX, e.currentTarget);
        if (to !== useWorkspace.getState().favoriteTools.indexOf(p.id)) useWorkspace.getState().moveFavoriteTool(p.id, to);
      }}
      onPointerUp={() => setDragged(null)}
      onPointerCancel={() => { press.current = null; setDragged(null); }}
      // The click that ends a drag is not a choice of the tool.
      onClickCapture={(e) => {
        const moved = press.current?.moved;
        press.current = null;
        if (moved) { e.stopPropagation(); e.preventDefault(); }
      }}>
      {favorites.map((id, i) => (
        <FavoriteButton key={id} id={id} index={i} count={favorites.length} dragging={dragged === id} />
      ))}
    </div>
  );
}

/** Floats over the charts. Dropping it on the top bar docks it there. */
function FloatingBar() {
  const { ref, style: placement, handle } = useDraggable(STORAGE_KEY);
  // Only a drag that began on the bar itself (not a tool being reordered) can dock it.
  const carrying = useRef(false);
  const drag = {
    ...handle,
    onPointerDown(e: PointerEvent<HTMLDivElement>) {
      carrying.current = e.button === 0 && !(e.target as Element).closest('button:not([data-drag-handle]), [data-favorite-row]');
      handle.onPointerDown(e);
    },
    onPointerMove(e: PointerEvent<HTMLDivElement>) {
      handle.onPointerMove(e);
      if (carrying.current) topBar()?.toggleAttribute('data-drop', overTopBar(e.clientY));
    },
    onPointerUp(e: PointerEvent<HTMLDivElement>) {
      const drop = carrying.current && overTopBar(e.clientY);
      carrying.current = false;
      topBar()?.removeAttribute('data-drop');
      handle.onPointerUp();
      if (drop) dock();
    },
    onPointerCancel() {
      carrying.current = false;
      topBar()?.removeAttribute('data-drop');
      handle.onPointerCancel();
    },
  };
  const dock = () => useWorkspace.getState().setFavoriteDock('header');

  return (
    <div ref={ref} role="toolbar" aria-label="Favourite drawing tools" style={placement} {...drag}
      className={`anim-fade absolute z-20 flex w-max max-w-[calc(100%-0.5rem)] items-center rounded-lg border border-line bg-raised p-0.5 shadow-lg shadow-black/25 ${
        // Starts at the top centre. Centred without a transform, which would upset dragging.
        placement ? '' : 'inset-x-0 top-12 mx-auto'
      }`}>
      <button type="button" data-drag-handle aria-label="Move favourites toolbar (drag, or use the arrow keys)"
        data-tip="Drag to move. Drop on the top bar to dock it there" data-tip-side="bottom"
        className="flex h-9 w-5 shrink-0 cursor-move touch-none items-center justify-center text-mute hover:text-ink">
        <GripVertical size={16} />
      </button>
      <Row />
      <IconButton label="Dock favourites toolbar in the top bar" className="!h-9 !min-w-8 !cursor-pointer" onClick={dock}>
        <PanelTop size={18} strokeWidth={1.5} />
      </IconButton>
    </div>
  );
}

/** The same toolbar docked in the top bar. Dragging it down over the charts floats it again. */
function DockedBar() {
  const float = () => {
    // Starts from the default place, as a toolbar that was never moved.
    safeStorage.removeItem(STORAGE_KEY);
    useWorkspace.getState().setFavoriteDock('float');
  };
  return (
    <div role="toolbar" aria-label="Favourite drawing tools" className="flex shrink-0 items-center rounded-md border border-line bg-raised/60 p-0.5">
      <button type="button" data-drag-handle aria-label="Float favourites toolbar over the chart (drag down, or press Enter)"
        data-tip="Drag down over the chart to float it" data-tip-side="bottom"
        className="flex h-8 w-5 shrink-0 cursor-move touch-none items-center justify-center text-mute hover:text-ink"
        onPointerDown={(e) => { if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => { if (e.buttons === 1 && e.clientY > (topBar()?.getBoundingClientRect().bottom ?? 0) + 8) float(); }}
        onClick={float}>
        <GripVertical size={16} />
      </button>
      <Row />
      <IconButton label="Float favourites toolbar over the chart" className="!h-9 !min-w-8 !cursor-pointer" onClick={float}>
        <PanelBottomOpen size={18} strokeWidth={1.5} />
      </IconButton>
    </div>
  );
}

/** The floating toolbar of starred drawing tools, which can be dragged over the charts. */
export function FavoriteToolbar() {
  const shown = useWorkspace((s) => s.favoriteBar && s.favoriteTools.length > 0 && s.favoriteDock === 'float');
  return shown ? <FloatingBar /> : null;
}

/** Shown in the top bar once the toolbar has been docked there. */
export function DockedFavoriteToolbar() {
  const shown = useWorkspace((s) => s.favoriteBar && s.favoriteTools.length > 0 && s.favoriteDock === 'header');
  return shown ? <DockedBar /> : null;
}
