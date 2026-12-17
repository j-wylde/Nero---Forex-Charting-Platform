'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface Props {
  trigger: (open: boolean, toggle: () => void) => ReactNode;
  children: (close: () => void) => ReactNode;
  placement?: 'below' | 'right';
  width?: number;
}

/** Popover rendered in a portal so scrolling toolbars cannot clip it. */
export function Menu({ trigger, children, placement = 'below', width = 220 }: Props) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<CSSProperties>({ left: 0, top: 0, maxHeight: 400 });
  const anchor = useRef<HTMLSpanElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);

  useLayoutEffect(() => {
    if (!open || !anchor.current) return;
    const rect = anchor.current.getBoundingClientRect();
    const left = placement === 'right' ? rect.right + 4 : rect.left;
    const top = Math.max(4, placement === 'right' ? Math.min(rect.top, window.innerHeight - 260) : rect.bottom + 4);
    // Near the bottom of the screen the menu opens upwards instead.
    const roomBelow = window.innerHeight - top - 8;
    const up = placement === 'below' && roomBelow < 260 && rect.top > roomBelow;
    setPosition({
      left: Math.max(4, Math.min(left, window.innerWidth - width - 4)),
      ...(up
        ? { bottom: window.innerHeight - rect.top + 4, maxHeight: rect.top - 12 }
        : { top, maxHeight: roomBelow }),
    });
  }, [open, placement, width]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!panel.current?.contains(target) && !anchor.current?.contains(target)) close();
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', key);
    // A phone keyboard opening shrinks the window's height; only a change of width (rotating, resizing) closes the menu.
    const width = window.innerWidth;
    const resized = () => { if (window.innerWidth !== width) close(); };
    window.addEventListener('resize', resized);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', key);
      window.removeEventListener('resize', resized);
    };
  }, [open, close]);

  return (
    <>
      <span ref={anchor} className="inline-flex shrink-0">{trigger(open, () => setOpen((v) => !v))}</span>
      {open &&
        createPortal(
          <div
            ref={panel}
            className="anim-pop fixed z-50 overflow-y-auto rounded-lg border border-line bg-raised py-1.5 text-sm shadow-xl shadow-black/30"
            style={{ ...position, width }}
          >
            {children(close)}
          </div>,
          // A modal dialog sits in the top layer, as does the fullscreen root, so stay inside either.
          anchor.current?.closest('dialog') ?? document.fullscreenElement ?? document.body,
        )}
    </>
  );
}

export function MenuItem({ onClick, active, children, hint }: { onClick: () => void; active?: boolean; children: ReactNode; hint?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`touch-target flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-hover ${active ? 'text-accent' : ''}`}
    >
      <span className="flex items-center gap-2">{children}</span>
      {hint && <span className="text-xs text-mute">{hint}</span>}
    </button>
  );
}

export const MenuLabel = ({ children }: { children: ReactNode }) => (
  <div className="px-3 pt-2 pb-1 text-[11px] font-medium text-mute">{children}</div>
);
