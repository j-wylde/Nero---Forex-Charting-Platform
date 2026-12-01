'use client';

import {
  ArrowDownToLine, ArrowUpToLine, Bell, Camera, ClipboardPaste, Copy, CopyPlus, EyeOff, Lock, LockOpen,
  Minus, RotateCcw, Settings, SeparatorVertical, SquareFunction, Trash2,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { draftAlert } from '@/lib/alerts/draft';
import { supportsDrawingAlert } from '@/lib/alerts/engine';
import { createDrawing, DRAWING_META, toolDefaults, type DrawingType } from '@/lib/drawings/model';
import { findSymbol, tickerOf } from '@/lib/market/symbols';
import { useReplay } from '@/store/replay';
import { useRuntime, type ChartMenu as Request } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';
import { exportImage } from './ExportMenu';

interface ItemProps {
  icon: ReactNode;
  label: string;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

const SIZE = { size: 17, strokeWidth: 1.6, 'aria-hidden': true } as const;

function Panel({ request }: { request: Request }) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const symbol = useWorkspace((s) => s.chart.symbol);
  const drawing = useWorkspace((s) => s.drawings[s.chart.symbol]?.find((d) => d.id === request.drawingId));
  const drawings = useWorkspace((s) => s.drawings[s.chart.symbol]?.filter((d) => s.removeLocked || !d.locked).length ?? 0);
  const indicators = useWorkspace((s) => s.chart.indicators.length + s.chart.scripts.length);
  const clipboard = useWorkspace((s) => s.clipboard);
  const locked = useWorkspace((s) => s.lockDrawings);
  const hidden = useRuntime((s) => s.hideDrawings);
  const replaying = useReplay((s) => s.status !== 'off');
  const close = () => useRuntime.setState({ chartMenu: null });
  const market = findSymbol(symbol);
  const price = request.price.toFixed(market?.precision ?? 5);
  const ticker = tickerOf(symbol);

  // Opens beside the pointer, turning back from the right and bottom edges.
  useLayoutEffect(() => {
    const box = ref.current!.getBoundingClientRect();
    const left = request.clientX + box.width + 8 > window.innerWidth ? request.clientX - box.width : request.clientX;
    const top = Math.min(request.clientY, window.innerHeight - box.height - 8);
    setAt({ left: Math.max(4, left), top: Math.max(4, top) });
  }, [request]);

  useEffect(() => {
    if (at) ref.current?.querySelector<HTMLButtonElement>('[role=menuitem]:not(:disabled)')?.focus({ preventScroll: true });
  }, [at]);

  useEffect(() => {
    const outside = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && close();
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close();
    };
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('blur', close);
    };
  }, []);

  /** Arrow keys move between items, and stay away from the chart's shortcuts. */
  const move = (e: KeyboardEvent) => {
    e.stopPropagation();
    const items = [...ref.current!.querySelectorAll<HTMLButtonElement>('[role=menuitem]:not(:disabled)')];
    const now = items.indexOf(document.activeElement as HTMLButtonElement);
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    items[(now + step + items.length) % items.length]?.focus();
  };

  const item = ({ icon, label, hint, danger, disabled, onClick }: ItemProps) => (
    <button type="button" role="menuitem" disabled={disabled} onClick={() => { onClick(); close(); }}
      className={`touch-target flex w-full items-center gap-3 px-3 py-1.5 text-left whitespace-nowrap outline-none enabled:hover:bg-hover enabled:focus-visible:bg-hover disabled:opacity-40 ${danger ? 'text-down' : ''}`}>
      <span className="text-mute">{icon}</span>
      <span className="flex-1">{label}</span>
      {hint && <kbd className="pl-4 font-sans text-[11px] text-mute">{hint}</kbd>}
    </button>
  );
  const line = <div role="separator" className="my-1 border-t border-line" />;

  const place = (type: DrawingType) => {
    const w = useWorkspace.getState();
    const added = createDrawing(type, [{ time: request.time, price: request.price }], toolDefaults(type, w.toolStyles));
    w.commitDrawings([...(w.drawings[symbol] ?? []), added], symbol);
  };
  const w = useWorkspace.getState();

  return (
    <div ref={ref} role="menu" aria-label={drawing ? `${DRAWING_META[drawing.type].label} actions` : 'Chart actions'}
      onKeyDown={move} onContextMenu={(e) => e.preventDefault()}
      style={at ?? { left: 0, top: 0, visibility: 'hidden' }}
      className={`fixed z-50 max-h-[calc(100dvh-1rem)] min-w-64 overflow-y-auto rounded-lg border border-line bg-raised py-1.5 text-[13px] text-ink shadow-2xl shadow-black/40 ${at ? 'anim-pop' : ''}`}>
      {drawing ? (
        <>
          <div className="px-3 pt-0.5 pb-1.5 text-[11px] font-medium text-mute uppercase">{DRAWING_META[drawing.type].label}</div>
          {item({ icon: <Settings {...SIZE} />, label: 'Settings…', onClick: () => useRuntime.setState({ editingDrawing: drawing.id, drawingTab: 'style' }) })}
          {supportsDrawingAlert(drawing.type) && !replaying && item({
            icon: <Bell {...SIZE} />, label: 'Add alert on this line',
            onClick: () => useRuntime.setState({ alertDraft: draftAlert({ kind: 'drawing', drawingId: drawing.id, op: 'cross' }) }),
          })}
          {line}
          {item({ icon: <CopyPlus {...SIZE} />, label: 'Clone', onClick: () => w.cloneDrawing(drawing.id) })}
          {item({ icon: <Copy {...SIZE} />, label: 'Copy', hint: 'Ctrl+C', onClick: () => { w.select(drawing.id); w.copySelected(); } })}
          {item({ icon: <ArrowUpToLine {...SIZE} />, label: 'Bring to front', onClick: () => w.reorderDrawing(drawing.id, 'front') })}
          {item({ icon: <ArrowDownToLine {...SIZE} />, label: 'Send to back', onClick: () => w.reorderDrawing(drawing.id, 'back') })}
          {line}
          {item({
            icon: drawing.locked ? <LockOpen {...SIZE} /> : <Lock {...SIZE} />, label: drawing.locked ? 'Unlock' : 'Lock',
            onClick: () => w.updateDrawing(drawing.id, { locked: !drawing.locked }),
          })}
          {item({
            icon: <EyeOff {...SIZE} />, label: 'Hide',
            onClick: () => {
              w.updateDrawing(drawing.id, { hidden: true });
              w.select(null);
              w.notify('Hidden. Show it again from the object tree in the bottom panel.');
            },
          })}
          {item({ icon: <Trash2 {...SIZE} />, label: 'Remove', hint: 'Del', danger: true, onClick: () => w.removeDrawing(drawing.id) })}
        </>
      ) : (
        <>
          {item({ icon: <RotateCcw {...SIZE} />, label: 'Reset chart view', hint: 'Alt+A', onClick: () => useRuntime.getState().panes[request.pane]?.controller?.showRecent() })}
          {line}
          {item({
            icon: <Copy {...SIZE} />, label: `Copy price ${price}`,
            onClick: () => {
              void navigator.clipboard?.writeText(price).then(
                () => w.notify(`Copied ${price}`),
                () => w.notify('The browser blocked clipboard access.'),
              );
            },
          })}
          {item({ icon: <ClipboardPaste {...SIZE} />, label: 'Paste drawing', hint: 'Ctrl+V', disabled: !clipboard, onClick: () => w.paste() })}
          {!replaying && item({
            icon: <Bell {...SIZE} />, label: `Add alert on ${ticker} at ${price}`,
            onClick: () => useRuntime.setState({ alertDraft: draftAlert({ kind: 'price', op: 'cross', value: request.price }) }),
          })}
          {item({ icon: <Minus {...SIZE} />, label: `Draw horizontal line at ${price}`, onClick: () => place('hline') })}
          {item({ icon: <SeparatorVertical {...SIZE} />, label: 'Draw vertical line here', onClick: () => place('vline') })}
          {line}
          {item({
            icon: locked ? <LockOpen {...SIZE} /> : <Lock {...SIZE} />, label: locked ? 'Unlock all drawings' : 'Lock all drawings',
            onClick: () => useWorkspace.setState({ lockDrawings: !locked }),
          })}
          {item({
            icon: <EyeOff {...SIZE} />, label: hidden ? 'Show all drawings' : 'Hide all drawings',
            onClick: () => { w.select(null); useRuntime.setState({ hideDrawings: !hidden }); },
          })}
          {item({ icon: <Trash2 {...SIZE} />, label: `Remove ${drawings} drawing${drawings === 1 ? '' : 's'}`, disabled: !drawings, onClick: () => w.removeObjects('drawings') })}
          {item({ icon: <Trash2 {...SIZE} />, label: `Remove ${indicators} indicator${indicators === 1 ? '' : 's'}`, disabled: !indicators, onClick: () => w.removeObjects('indicators') })}
          {line}
          {item({ icon: <SquareFunction {...SIZE} />, label: 'Indicators…', onClick: () => useRuntime.getState().open('indicators') })}
          {item({ icon: <Camera {...SIZE} />, label: 'Download chart image', onClick: () => void exportImage('png') })}
          {item({ icon: <Settings {...SIZE} />, label: 'Chart settings…', onClick: () => useRuntime.getState().open('settings') })}
        </>
      )}
    </div>
  );
}

/** The menu opened by right clicking, or long pressing, a chart. */
export function ChartMenu() {
  const request = useRuntime((s) => s.chartMenu);
  const symbol = useWorkspace((s) => s.chart.symbol);
  // Switching market or chart leaves the menu's price meaningless.
  useEffect(() => useRuntime.setState({ chartMenu: null }), [symbol]);
  if (!request) return null;
  return createPortal(<Panel request={request} />, document.fullscreenElement ?? document.body);
}
