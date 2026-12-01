'use client';

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type RefObject } from 'react';

interface Position {
  x: number;
  y: number;
}

/**
 * Lets a dialog be dragged by its header, staying wholly on screen. It opens in
 * the middle each time. Position is set with left and top rather than a
 * transform, which would move the menus that are fixed inside the dialog.
 */
export function useDialogDrag(ref: RefObject<HTMLDialogElement | null>) {
  const [position, setPosition] = useState<Position | null>(null);
  const grab = useRef<Position | null>(null);
  const moved = position !== null;

  const clamp = ({ x, y }: Position): Position => {
    const node = ref.current;
    if (!node) return { x, y };
    return {
      x: Math.round(Math.max(0, Math.min(x, window.innerWidth - node.offsetWidth))),
      y: Math.round(Math.max(0, Math.min(y, window.innerHeight - node.offsetHeight))),
    };
  };

  // Another tab may make the dialog taller, or the window may shrink.
  useEffect(() => {
    const node = ref.current;
    if (!node || !moved) return;
    const keepIn = () => setPosition((current) => {
      if (!current) return current;
      const next = clamp(current);
      return next.x === current.x && next.y === current.y ? current : next;
    });
    const observer = new ResizeObserver(keepIn);
    observer.observe(node);
    window.addEventListener('resize', keepIn);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', keepIn);
    };
  });

  const stop = () => {
    grab.current = null;
  };
  const handle = {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      const node = ref.current;
      if (!node || event.button !== 0 || (event.target as Element).closest('button, input, select, textarea, a')) return;
      event.preventDefault();
      const rect = node.getBoundingClientRect();
      grab.current = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      if (grab.current) setPosition(clamp({ x: event.clientX - grab.current.x, y: event.clientY - grab.current.y }));
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onLostPointerCapture: stop,
  };

  const style: CSSProperties | undefined = position
    ? { margin: 0, left: position.x, top: position.y, right: 'auto', bottom: 'auto' }
    : undefined;
  return { handle, style };
}
