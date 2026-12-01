'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { safeStorage } from '@/store/storage';

interface Position {
  x: number;
  y: number;
}

function saved(key: string): Position | null {
  try {
    const value = JSON.parse((safeStorage.getItem(key) as string | null) ?? 'null') as Position | null;
    return value && Number.isFinite(value.x) && Number.isFinite(value.y) ? value : null;
  } catch {
    return null;
  }
}

/** Controls that must keep working normally when the pointer goes down on them. */
const CONTROLS = 'button:not([data-drag-handle]), input, select, textarea, a';

/**
 * Lets a floating panel be dragged within its parent, remembering where it was
 * left. Until it is first moved, `style` is undefined and CSS decides the place.
 */
export function useDraggable(storageKey: string) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState<Position | null>(() => saved(storageKey));
  const grab = useRef<Position | null>(null);

  /** Keeps the whole panel inside its parent. */
  const clamp = useCallback(({ x, y }: Position): Position => {
    const node = ref.current;
    const parent = node?.offsetParent as HTMLElement | null;
    if (!node || !parent) return { x, y };
    return {
      x: Math.round(Math.max(0, Math.min(x, parent.clientWidth - node.offsetWidth))),
      y: Math.round(Math.max(0, Math.min(y, parent.clientHeight - node.offsetHeight))),
    };
  }, []);

  const move = (next: Position) => {
    const placed = clamp(next);
    setPosition(placed);
    safeStorage.setItem(storageKey, JSON.stringify(placed));
  };

  // The parent may have shrunk, e.g. a smaller chart in a grid.
  const attach = useCallback((node: HTMLDivElement | null) => {
    ref.current = node;
    if (node) setPosition((current) => (current ? clamp(current) : current));
  }, [clamp]);

  useEffect(() => {
    const parent = ref.current?.offsetParent;
    if (!parent) return;
    const observer = new ResizeObserver(() => setPosition((current) => {
      if (!current) return current;
      const next = clamp(current);
      return next.x === current.x && next.y === current.y ? current : next;
    }));
    observer.observe(parent);
    return () => observer.disconnect();
  });

  const handle = {
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      const node = ref.current;
      if (!node || event.button !== 0 || (event.target as Element).closest(CONTROLS)) return;
      event.preventDefault();
      grab.current = { x: event.clientX - node.offsetLeft, y: event.clientY - node.offsetTop };
      node.setPointerCapture(event.pointerId);
    },
    onPointerMove(event: PointerEvent<HTMLDivElement>) {
      if (grab.current) move({ x: event.clientX - grab.current.x, y: event.clientY - grab.current.y });
    },
    onPointerUp() {
      grab.current = null;
    },
    onPointerCancel() {
      grab.current = null;
    },
    onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
      const node = ref.current;
      const step = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[event.key];
      if (!node || !step || !(event.target as Element).closest('[data-drag-handle]')) return;
      event.preventDefault();
      event.stopPropagation();
      move({ x: node.offsetLeft + step[0], y: node.offsetTop + step[1] });
    },
  };

  /** Returns the panel to the place CSS gives it. */
  const reset = () => {
    grab.current = null;
    setPosition(null);
    safeStorage.removeItem(storageKey);
  };

  return {
    ref: attach,
    handle,
    reset,
    style: position ? { left: position.x, top: position.y } : undefined,
  };
}
