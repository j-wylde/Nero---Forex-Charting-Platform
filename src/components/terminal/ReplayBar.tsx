'use client';

import { GripVertical, PanelBottom, Pause, Play, SkipBack, SkipForward, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatPrice, formatTime } from '@/chart/format';
import { findSymbol, tickerOf } from '@/lib/market/symbols';
import { stepReplay, togglePlay } from '@/lib/replay/controls';
import { tradeMove } from '@/lib/journal';
import { REPLAY_SPEEDS, useReplay } from '@/store/replay';
import { useActivePane } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';
import { IconButton } from '@/components/ui/IconButton';
import { Select } from '@/components/ui/Fields';
import { useDraggable } from '@/components/ui/useDraggable';

function StartPicker() {
  const [date, setDate] = useState('');
  const start = () => {
    // The input is local wall-clock time.
    const time = Math.floor(new Date(date).getTime() / 1000);
    if (Number.isFinite(time) && time < Date.now() / 1000) useReplay.getState().start(time);
    else useWorkspace.getState().notify('Choose a start date in the past.');
  };
  return (
    <>
      <span className="font-medium">Bar replay:</span>
      <span className="text-mute">click a bar on the chart, or</span>
      <input type="datetime-local" aria-label="Replay start date" className="field !h-8 !w-52" value={date} onChange={(e) => setDate(e.target.value)} />
      <button type="button" className="btn btn-primary" disabled={!date} onClick={start}>Start here</button>
    </>
  );
}

function Practice() {
  const symbol = useWorkspace((s) => s.chart.symbol);
  const timezone = useWorkspace((s) => s.chart.settings.timezone);
  const candle = useActivePane((p) => p.replay?.last ?? null);
  const legend = useActivePane((p) => p.legend);
  const { position, closed, now } = useReplay();
  const [typedSize, setSize] = useState<string | null>(null);
  const [stop, setStop] = useState('');
  const [target, setTarget] = useState('');
  const market = findSymbol(symbol)!;
  // A micro lot for currency pairs; one unit of anything priced per coin, share or ounce.
  const size = typedSize ?? (market.category === 'forex' ? '1000' : '1');
  const last = candle ?? legend.candle;

  const order = (side: 'long' | 'short') => {
    if (!last) return;
    const level = (v: string) => (v.trim() === '' ? null : Number(v));
    const ok = useReplay.getState().open({ side, size: Number(size), stop: level(stop), target: level(target) }, symbol, last);
    if (!ok) useWorkspace.getState().notify('Check the size, and that stop and target are on the correct sides of the price.');
  };

  const open = position?.symbol === symbol && last ? tradeMove(position, last.close) * position.size : null;
  const total = closed.reduce((sum, t) => sum + (t.exit === null ? 0 : tradeMove(t, t.exit) * t.size), 0);
  const money = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

  return (
    <>
      <span className="text-[11px] text-mute" data-testid="replay-time">{formatTime(now, timezone, false)}</span>
      <span aria-hidden className="mx-1 h-5 w-px bg-line" />
      {position ? (
        <>
          <span className={position.side === 'long' ? 'text-up' : 'text-down'}>
            {position.side === 'long' ? 'Long' : 'Short'} {position.size} {tickerOf(position.symbol)} @ {formatPrice(position.entry, findSymbol(position.symbol)!.precision)}
          </span>
          {open !== null && <span className={open >= 0 ? 'text-up' : 'text-down'}>{money(open)}</span>}
          <button type="button" className="btn" disabled={open === null || !last} onClick={() => last && useReplay.getState().close(last.close)}>
            Close trade
          </button>
        </>
      ) : (
        <>
          <input aria-label="Trade size" inputMode="decimal" title="Size in units" className="field !h-8 !w-20" value={size} onChange={(e) => setSize(e.target.value)} />
          <input aria-label="Stop loss" inputMode="decimal" placeholder="Stop" className="field !h-8 !w-24" value={stop} onChange={(e) => setStop(e.target.value)} />
          <input aria-label="Take profit" inputMode="decimal" placeholder="Target" className="field !h-8 !w-24" value={target} onChange={(e) => setTarget(e.target.value)} />
          <button type="button" className="btn !border-up !text-up" onClick={() => order('long')}>Buy</button>
          <button type="button" className="btn !border-down !text-down" onClick={() => order('short')}>Sell</button>
        </>
      )}
      {closed.length > 0 && (
        <span className="text-[11px] text-mute" title="Price move × size, in each market’s quote currency, before costs. Saved to the journal.">
          {closed.length} closed · <span className={total >= 0 ? 'text-up' : 'text-down'}>{money(total)}</span>
        </span>
      )}
    </>
  );
}

export function ReplayBar() {
  const status = useReplay((s) => s.status);
  const playing = useReplay((s) => s.playing);
  const speed = useReplay((s) => s.speed);
  const positionOpen = useReplay((s) => s.position !== null);
  // Docked under the chart until it is dragged out over it.
  const { ref, style: placement, handle, reset } = useDraggable('forexcharts.replayBar');

  // A step is scheduled only after the previous one finished loading.
  useEffect(() => {
    if (status !== 'on' || !playing) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      await stepReplay(1);
      if (!cancelled && useReplay.getState().playing) timer = setTimeout(tick, useReplay.getState().speed);
    };
    timer = setTimeout(tick, speed);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [status, playing, speed]);

  // Leaving the screen ends replay, so a later visit starts on live data.
  useEffect(() => () => useReplay.getState().exit(), []);

  if (status === 'off') return null;
  return (
    <div ref={ref} role="toolbar" aria-label="Bar replay" style={placement} {...handle}
      className={`flex cursor-grab flex-wrap items-center gap-1.5 bg-panel px-2 py-1 active:cursor-grabbing ${
        placement ? 'absolute z-20 w-max max-w-[calc(100%-1rem)] rounded-lg border border-line shadow-xl shadow-black/30' : 'shrink-0 border-t border-line'}`}>
      <button type="button" data-drag-handle aria-label="Move replay bar (drag, or use the arrow keys)"
        className="flex h-8 w-4 shrink-0 cursor-grab touch-none items-center justify-center text-mute hover:text-ink active:cursor-grabbing">
        <GripVertical size={16} />
      </button>
      {status === 'picking' ? (
        <StartPicker />
      ) : (
        <>
          <IconButton label="Choose another start" onClick={() => useReplay.getState().pick()}><span className="px-1 text-xs">Start…</span></IconButton>
          <IconButton label={positionOpen ? 'Close the trade to step back' : 'Step back'} disabled={positionOpen} onClick={() => void stepReplay(-1)}><SkipBack size={20} strokeWidth={1.6} /></IconButton>
          <IconButton label={playing ? 'Pause (Shift+↓)' : 'Play (Shift+↓)'} onClick={togglePlay}>{playing ? <Pause size={20} strokeWidth={1.6} /> : <Play size={20} strokeWidth={1.6} />}</IconButton>
          <IconButton label="Step forward (Shift+→)" onClick={() => void stepReplay(1)}><SkipForward size={20} strokeWidth={1.6} /></IconButton>
          <Select label="Replay speed" className="!w-28" value={speed} options={REPLAY_SPEEDS.map((s) => ({ value: s.ms, label: s.label }))}
            onChange={(ms) => useReplay.setState({ speed: ms })} />
          <Practice />
        </>
      )}
      <span className="flex-1" />
      {placement && <IconButton label="Dock replay bar" onClick={reset}><PanelBottom size={18} /></IconButton>}
      <IconButton label="Exit replay" onClick={() => useReplay.getState().exit()}><X size={20} /></IconButton>
    </div>
  );
}
