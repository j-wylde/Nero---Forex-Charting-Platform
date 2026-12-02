'use client';

import { GripVertical } from 'lucide-react';
import { useRef, useState } from 'react';
import { CURSOR_LABELS, DRAWING_META, type CursorMode, type DrawingType, type FavoriteTool } from '@/lib/drawings/model';
import { useWorkspace } from '@/store/workspace';
import { CURSOR_ICONS, TOOL_ICONS } from '@/components/icons/ToolIcons';
import { IconButton } from '@/components/ui/IconButton';
import { useDraggable } from '@/components/ui/useDraggable';

/** Pointer movement before a press becomes a drag, so an ordinary click still selects the tool. */
const DRAG_THRESHOLD = 5;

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

function Bar() {
  const favorites = useWorkspace((s) => s.favoriteTools);
  const { ref, style: placement, handle } = useDraggable('forexcharts.favoriteToolbar');
  // Pressing a tool and sliding sideways moves it along the bar. The pointer is held by the
  // bar itself, which stays put while the buttons change places.
  const press = useRef<{ id: FavoriteTool; x: number; moved: boolean } | null>(null);
  const [dragged, setDragged] = useState<FavoriteTool | null>(null);

  const slotAt = (x: number, row: HTMLElement) => {
    const buttons = [...row.children] as HTMLElement[];
    const at = buttons.findIndex((b) => { const r = b.getBoundingClientRect(); return x >= r.left && x < r.right; });
    if (at >= 0) return at;
    return x < buttons[0].getBoundingClientRect().left ? 0 : buttons.length - 1;
  };

  return (
    <div ref={ref} role="toolbar" aria-label="Favourite drawing tools" style={placement} {...handle}
      className={`anim-fade absolute z-20 flex w-max max-w-[calc(100%-0.5rem)] items-center rounded-lg border border-line bg-raised p-0.5 shadow-lg shadow-black/25 ${
        // Starts at the top centre. Centred without a transform, which would upset dragging.
        placement ? '' : 'inset-x-0 top-12 mx-auto'
      }`}>
      <button type="button" data-drag-handle aria-label="Move favourites toolbar (drag, or use the arrow keys)"
        className="flex h-9 w-5 shrink-0 cursor-move touch-none items-center justify-center text-mute hover:text-ink">
        <GripVertical size={16} />
      </button>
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
    </div>
  );
}

/** The floating toolbar of starred drawing tools, which can be dragged over the charts. */
export function FavoriteToolbar() {
  const shown = useWorkspace((s) => s.favoriteBar && s.favoriteTools.length > 0);
  return shown ? <Bar /> : null;
}
