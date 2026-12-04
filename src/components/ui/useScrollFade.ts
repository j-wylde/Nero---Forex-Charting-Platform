'use client';

import { useCallback } from 'react';

/**
 * Marks which edges of a sideways-scrolling bar have more content, so CSS can
 * fade them. Without it a cut-off toolbar looks like the end of the toolbar.
 * Use as a ref, together with the `scroll-fade` class.
 */
export function useScrollFade<T extends HTMLElement>() {
  return useCallback((bar: T | null) => {
    if (!bar) return;
    const update = () => {
      bar.toggleAttribute('data-fade-start', bar.scrollLeft > 1);
      bar.toggleAttribute('data-fade-end', bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 1);
    };
    const size = new ResizeObserver(update);
    size.observe(bar);
    // Buttons that appear or change label alter the scroll width, not the bar's own size.
    const content = new MutationObserver(update);
    content.observe(bar, { childList: true, subtree: true, characterData: true });
    bar.addEventListener('scroll', update, { passive: true });
    update();
    return () => {
      size.disconnect();
      content.disconnect();
      bar.removeEventListener('scroll', update);
    };
  }, []);
}
