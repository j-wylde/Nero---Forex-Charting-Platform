'use client';

import { Trash2 } from 'lucide-react';
import { useEffect, useState, type PointerEvent, type RefObject } from 'react';
import type { AlertPlacement } from '@/chart/AlertLines';
import type { ChartController } from '@/chart/ChartController';
import { formatPrice } from '@/chart/format';
import { OP_LABELS } from '@/lib/alerts/model';
import { findSymbol, tickerOf } from '@/lib/market/symbols';
import { useRuntime } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';

const EMPTY: AlertPlacement = { marks: [], axisWidth: 0, height: 0, dragging: null };

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The label, drag handle and delete button on each price alert line of a chart. */
export function AlertOverlay({ view, symbol }: { view: RefObject<ChartController | null>; symbol: string }) {
  const [placement, setPlacement] = useState(EMPTY);
  const alerts = useWorkspace((s) => s.alerts);
  // The controller exists once the pane's first effect has run.
  const ready = useRuntime((s) => s.panes.some((p) => p?.controller));

  useEffect(() => view.current?.alerts.watch(setPlacement), [view, ready]);

  const precision = findSymbol(symbol)?.precision ?? 5;
  const ticker = tickerOf(symbol);

  return placement.marks.map(({ id, price, y }) => {
    const alert = alerts.find((a) => a.id === id);
    // A line scrolled out of the price range has nowhere to hang its label.
    if (!alert || alert.symbol !== symbol || alert.condition.kind !== 'price' || y < 0 || y > placement.height) return null;
    const text = `${ticker} ${sentence(OP_LABELS[alert.condition.op])} ${formatPrice(price, precision)}`;
    const grab = (event: PointerEvent) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      view.current?.alerts.grab(id, event);
    };
    const edit = () => useRuntime.setState({ alertDraft: alert });
    const active = placement.dragging === id;
    return (
      <div key={id} role="group" aria-label={`Alert: ${text}`} data-alert={id}
        className="pointer-events-none absolute left-0 z-10 h-0" style={{ top: y, right: placement.axisWidth }}>
        <div className={`pointer-events-auto absolute top-0 right-24 flex h-6 max-w-[calc(100%-7rem)] -translate-y-1/2 items-center overflow-hidden rounded border bg-raised text-xs text-ink shadow-md ${active ? 'border-accent' : 'border-accent/70'}`}>
          <button type="button" title="Drag to move. Double-click to edit." aria-label={`Move or edit alert: ${text}`}
            onPointerDown={grab} onDoubleClick={edit}
            // Enter or Space; pointer clicks are drags, so they are ignored here.
            onClick={(e) => e.detail === 0 && edit()}
            className="touch-none truncate px-2 leading-6 whitespace-nowrap !cursor-grab active:!cursor-grabbing">
            {text}
          </button>
          <button type="button" aria-label={`Delete alert: ${text}`} title="Delete alert"
            onClick={() => {
              const w = useWorkspace.getState();
              w.removeAlert(id);
              w.notify('Alert deleted');
            }}
            className="grid h-6 w-7 shrink-0 place-items-center border-l border-line text-mute hover:bg-hover hover:text-down">
            <Trash2 size={13} aria-hidden />
          </button>
        </div>
        <span aria-hidden data-alert-handle onPointerDown={grab} onDoubleClick={edit}
          className="pointer-events-auto absolute top-0 right-8 grid size-5 -translate-y-1/2 cursor-grab touch-none place-items-center active:cursor-grabbing pointer-coarse:size-8">
          <span className={`size-3 rounded-full border-2 border-accent ${active ? 'bg-accent' : 'bg-panel'}`} />
        </span>
      </div>
    );
  });
}
