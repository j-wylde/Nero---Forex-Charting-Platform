'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

type Side = 'top' | 'right' | 'bottom' | 'left';

interface Tip {
  target: HTMLElement;
  text: string;
  keys: string | null;
  side: Side;
}

const DELAY = 350;
/** Moving between buttons soon after one tooltip shows the next at once. */
const WARM = 500;
const GAP = 8;

/** Splits "Undo (Ctrl+Z)" into its name and its keys. */
export function splitShortcut(label: string): { text: string; keys: string | null } {
  const match = /^(.*?)\s*\(((?:Ctrl|Alt|Shift|Esc)[^)]*)\)$/.exec(label);
  return match ? { text: match[1], keys: match[2] } : { text: label, keys: null };
}

/** One tooltip for every element with `data-tip`, shown to mouse and keyboard users. */
export function Tooltips() {
  const [tip, setTip] = useState<Tip | null>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const bubble = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let current: HTMLElement | null = null;
    let hidden = 0;
    const hide = () => {
      if (timer) clearTimeout(timer);
      if (current) hidden = Date.now();
      current = null;
      setTip(null);
      setAt(null);
    };
    const show = (target: HTMLElement) => {
      if (target === current) return;
      const warm = current !== null || Date.now() - hidden < WARM;
      hide();
      current = target;
      timer = setTimeout(() => {
        const label = target.dataset.tip;
        // A button whose menu is open does not need explaining.
        if (!label || !target.isConnected || target.getAttribute('aria-expanded') === 'true') return;
        setTip({ target, side: (target.dataset.tipSide as Side) || 'bottom', ...splitShortcut(label) });
      }, warm ? 40 : DELAY);
    };
    const find = (node: EventTarget | null) => (node instanceof Element ? node.closest<HTMLElement>('[data-tip]') : null);
    const over = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const target = find(e.target);
      if (target) show(target);
      else if (current) hide();
    };
    const focus = (e: FocusEvent) => {
      const target = find(e.target);
      if (target?.matches(':focus-visible')) show(target);
    };
    document.addEventListener('pointerover', over, true);
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('focusin', focus);
    document.addEventListener('focusout', hide);
    document.addEventListener('keydown', hide, true);
    window.addEventListener('scroll', hide, true);
    return () => {
      hide();
      document.removeEventListener('pointerover', over, true);
      document.removeEventListener('pointerdown', hide, true);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('focusout', hide);
      document.removeEventListener('keydown', hide, true);
      window.removeEventListener('scroll', hide, true);
    };
  }, []);

  useLayoutEffect(() => {
    if (!tip || !bubble.current) return;
    const anchor = tip.target.getBoundingClientRect();
    const { width, height } = bubble.current.getBoundingClientRect();
    let side = tip.side;
    if (side === 'bottom' && anchor.bottom + GAP + height > window.innerHeight) side = 'top';
    if (side === 'top' && anchor.top - GAP - height < 0) side = 'bottom';
    if (side === 'right' && anchor.right + GAP + width > window.innerWidth) side = 'left';
    const centreX = anchor.left + anchor.width / 2 - width / 2;
    const centreY = anchor.top + anchor.height / 2 - height / 2;
    const left = side === 'right' ? anchor.right + GAP : side === 'left' ? anchor.left - GAP - width : centreX;
    const top = side === 'bottom' ? anchor.bottom + GAP : side === 'top' ? anchor.top - GAP - height : centreY;
    setAt({
      left: Math.max(4, Math.min(left, window.innerWidth - width - 4)),
      top: Math.max(4, Math.min(top, window.innerHeight - height - 4)),
    });
  }, [tip]);

  if (!tip) return null;
  return createPortal(
    <div ref={bubble} role="tooltip" style={at ?? { left: 0, top: 0, visibility: 'hidden' }}
      className={`pointer-events-none fixed z-[60] flex max-w-72 items-center gap-2 rounded-md bg-ink px-2 py-1 text-xs font-medium text-panel shadow-lg shadow-black/30 ${at ? 'anim-fade' : ''}`}>
      {tip.text}
      {tip.keys && <kbd className="rounded border border-panel/30 px-1 font-sans text-[10px]">{tip.keys}</kbd>}
    </div>,
    tip.target.closest('dialog') ?? document.fullscreenElement ?? document.body,
  );
}
