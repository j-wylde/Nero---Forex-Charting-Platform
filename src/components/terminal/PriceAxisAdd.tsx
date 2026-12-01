'use client';

import { Bell, BellPlus, Minus, Plus } from 'lucide-react';
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { ChartController, PricePoint } from '@/chart/ChartController';
import { draftAlert } from '@/lib/alerts/draft';
import { createDrawing, toolDefaults } from '@/lib/drawings/model';
import { findSymbol, tickerOf } from '@/lib/market/symbols';
import { useRuntime } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';

interface Props {
  area: RefObject<HTMLElement | null>;
  view: RefObject<ChartController | null>;
  symbol: string;
  replaying: boolean;
}

/** The "+" beside the price scale: acts on the price under the pointer. */
export function PriceAxisAdd({ area, view, symbol, replaying }: Props) {
  const [point, setPoint] = useState<PricePoint | null>(null);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const pinned = useRef(false);
  pinned.current = open;
  const hovering = useRef(false);
  /** Screen height the price was read at. */
  const pointerY = useRef(0);

  useEffect(() => {
    const element = area.current;
    if (!element) return;
    const follow = (e: PointerEvent) => {
      if (pinned.current) return;
      const target = e.target as Element;
      if (root.current?.contains(target)) return;
      // Hidden while panning or dragging, and over the legend or floating toolbars.
      const dragging = e.pointerType === 'mouse' && e.buttons !== 0;
      pointerY.current = e.clientY;
      setPoint(!dragging && target.closest('[data-price-surface]') ? view.current?.priceAt(e.clientY) ?? null : null);
    };
    // A finger lifting also "leaves", so touch keeps the button where it was tapped.
    const leave = (e: PointerEvent) => {
      if (!pinned.current && e.pointerType === 'mouse') setPoint(null);
    };
    element.addEventListener('pointermove', follow, true);
    element.addEventListener('pointerup', follow, true);
    element.addEventListener('pointerleave', leave);
    return () => {
      element.removeEventListener('pointermove', follow, true);
      element.removeEventListener('pointerup', follow, true);
      element.removeEventListener('pointerleave', leave);
    };
  }, [area, view]);

  useEffect(() => {
    setOpen(false);
    setPoint(null);
  }, [symbol, replaying]);

  const shown = point !== null;
  // Live prices can rescale the chart under a resting pointer, so the price is
  // re-read each frame and the button, its line and its label stay together.
  useEffect(() => {
    if (!shown || open) return;
    let held = NaN;
    let frame = requestAnimationFrame(function reread() {
      const next = view.current?.priceAt(pointerY.current);
      if (next) {
        setPoint((now) => (!now || (now.price === next.price && now.axisWidth === next.axisWidth) ? now : next));
        if (hovering.current && next.price !== held) {
          held = next.price;
          view.current?.holdCrosshair(next);
        }
      }
      frame = requestAnimationFrame(reread);
    });
    return () => cancelAnimationFrame(frame);
  }, [shown, open, view]);

  // The line stays on the chosen price for as long as its menu is open.
  const held = open ? point : null;
  useEffect(() => {
    const chart = view.current;
    if (held) chart?.holdCrosshair(held);
    return () => {
      if (!hovering.current) chart?.releaseCrosshair();
    };
  }, [held, view]);

  // A button that goes away never reports the pointer leaving it.
  useEffect(() => {
    if (shown) return;
    hovering.current = false;
    view.current?.releaseCrosshair();
  }, [shown, view]);

  useEffect(() => {
    if (!open) return;
    const dismiss = () => {
      setOpen(false);
      setPoint(null);
    };
    const outside = (e: PointerEvent) => !root.current?.contains(e.target as Node) && dismiss();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && dismiss();
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  if (!point) return <div ref={root} />;

  const precision = findSymbol(symbol)?.precision ?? 5;
  const ticker = tickerOf(symbol);
  const price = point.price.toFixed(precision);
  const done = () => {
    setOpen(false);
    setPoint(null);
  };
  const alertAt = () => draftAlert({ kind: 'price', op: 'cross', value: point.price });

  const setAlert = () => {
    const w = useWorkspace.getState();
    if (w.saveAlert(alertAt())) w.notify(`Alert set: ${ticker} crossing ${price}`);
    done();
  };
  const editAlert = () => {
    useRuntime.setState({ alertDraft: alertAt() });
    done();
  };
  const drawLine = () => {
    const w = useWorkspace.getState();
    const line = createDrawing('hline', [{ time: point.time, price: point.price }], toolDefaults('hline', w.toolStyles));
    w.commitDrawings([...(w.drawings[symbol] ?? []), line], symbol);
    done();
  };

  const item = 'touch-target flex w-full items-center gap-2 px-3 py-1.5 text-left whitespace-nowrap hover:bg-hover';

  return (
    <div ref={root}>
      <button
        type="button"
        aria-label={`Add at ${price}`}
        aria-haspopup="menu"
        aria-expanded={open}
        data-tip={`Add alert or line at ${price}`}
        data-tip-side="left"
        // Mouse events, which follow the chart's own "left" handling that clears the crosshair.
        onMouseEnter={() => { hovering.current = true; view.current?.holdCrosshair(point); }}
        onMouseMove={() => view.current?.holdCrosshair(point)}
        onMouseLeave={() => { hovering.current = false; if (!open) view.current?.releaseCrosshair(); }}
        onClick={() => setOpen((v) => !v)}
        className="absolute z-20 grid size-5 place-items-center rounded border border-line bg-raised text-ink shadow hover:border-accent hover:text-accent"
        style={{ top: point.y - 10, right: point.axisWidth + 1 }}
      >
        <Plus size={13} strokeWidth={2.5} aria-hidden />
      </button>
      {open && (
        <div
          role="menu"
          aria-label={`Actions at ${price}`}
          className="anim-pop absolute z-30 rounded-md border border-line bg-raised py-1 text-xs shadow-xl shadow-black/30"
          style={{
            top: Math.max(4, Math.min(point.y + 12, (area.current?.clientHeight ?? 400) - 108)),
            right: point.axisWidth + 1,
          }}
        >
          {!replaying && (
            <>
              <button type="button" role="menuitem" autoFocus className={item} onClick={setAlert}>
                <BellPlus size={14} aria-hidden /> Add alert on {ticker} at {price}
              </button>
              <button type="button" role="menuitem" className={item} onClick={editAlert}>
                <Bell size={14} aria-hidden /> Alert with options…
              </button>
            </>
          )}
          <button type="button" role="menuitem" className={item} onClick={drawLine}>
            <Minus size={14} aria-hidden /> Draw horizontal line at {price}
          </button>
        </div>
      )}
    </div>
  );
}
