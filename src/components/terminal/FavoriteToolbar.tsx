'use client';

import { GripVertical } from 'lucide-react';
import { CURSOR_LABELS, DRAWING_META, type CursorMode, type DrawingType, type FavoriteTool } from '@/lib/drawings/model';
import { useWorkspace } from '@/store/workspace';
import { CURSOR_ICONS, TOOL_ICONS } from '@/components/icons/ToolIcons';
import { IconButton } from '@/components/ui/IconButton';
import { useDraggable } from '@/components/ui/useDraggable';

function FavoriteButton({ id }: { id: FavoriteTool }) {
  const pointer = id.startsWith('cursor:') ? (id.slice('cursor:'.length) as CursorMode) : null;
  const drawing = pointer ? null : (id as DrawingType);
  const active = useWorkspace((s) => (pointer ? !s.tool && s.cursor === pointer : s.tool === drawing));
  const Icon = pointer ? CURSOR_ICONS[pointer] : TOOL_ICONS[drawing!];
  const label = pointer ? CURSOR_LABELS[pointer] : DRAWING_META[drawing!].label;

  return (
    <IconButton label={`Favourite tool: ${label}`} active={active} className="!h-9 !min-w-9"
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

  return (
    <div ref={ref} role="toolbar" aria-label="Favourite drawing tools" style={placement} {...handle}
      className={`anim-fade absolute z-20 flex w-max max-w-[calc(100%-0.5rem)] cursor-grab items-center rounded-lg border border-line bg-raised p-0.5 shadow-lg shadow-black/25 active:cursor-grabbing ${
        // Starts at the top centre. Centred without a transform, which would upset dragging.
        placement ? '' : 'inset-x-0 top-12 mx-auto'
      }`}>
      <button type="button" data-drag-handle aria-label="Move favourites toolbar (drag, or use the arrow keys)"
        className="flex h-9 w-5 shrink-0 cursor-grab touch-none items-center justify-center text-mute hover:text-ink active:cursor-grabbing">
        <GripVertical size={16} />
      </button>
      <div className="flex min-w-0 items-center overflow-x-auto">
        {favorites.map((id) => <FavoriteButton key={id} id={id} />)}
      </div>
    </div>
  );
}

/** The floating toolbar of starred drawing tools, which can be dragged over the charts. */
export function FavoriteToolbar() {
  const shown = useWorkspace((s) => s.favoriteBar && s.favoriteTools.length > 0);
  return shown ? <Bar /> : null;
}
