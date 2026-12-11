'use client';

import { GripVertical, PanelBottom, Pause, Play, Save, SkipBack, SkipForward, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatPrice, formatTime } from '@/chart/format';
import { findSymbol, tickerOf } from '@/lib/market/symbols';
import { timeframeLabel } from '@/lib/market/timeframes';
import { stepReplay, togglePlay } from '@/lib/replay/controls';
import { isPosition } from '@/lib/drawings/model';
import { openProfit, orderFromTool, practiceProfit } from '@/lib/trading/practice';
import { REPLAY_SPEEDS, useReplay } from '@/store/replay';
import { useActivePane } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';
import { IconButton } from '@/components/ui/IconButton';
import { Select } from '@/components/ui/Fields';
import { money, PracticeAccountDialog } from '@/components/journal/PracticeAccountDialog';
import { useDraggable } from '@/components/ui/useDraggable';

function StartPicker() {
  const [date, setDate] = useState('');
  const saved = useWorkspace((s) => s.replaySave);
  const timezone = useWorkspace((s) => s.chart.settings.timezone);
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
      {saved && (
        <>
          <span aria-hidden className="mx-1 h-5 w-px bg-line" />
          <button type="button" className="btn" data-tip="Continue the replay you saved, with its practice trades"
            onClick={() => useReplay.getState().resume()}>
            Resume saved: {tickerOf(saved.symbol)} {timeframeLabel(saved.timeframe)}, {formatTime(saved.now, timezone, false)}
          </button>
          <button type="button" className="btn" aria-label="Discard saved replay" data-tip="Discard the saved replay"
            onClick={() => useWorkspace.getState().setReplaySave(null)}>Discard</button>
        </>
      )}
    </>
  );
}

function Practice() {
  const symbol = useWorkspace((s) => s.chart.symbol);
  const timezone = useWorkspace((s) => s.chart.settings.timezone);
  const drawings = useWorkspace((s) => s.drawings[s.chart.symbol]);
  const selected = useWorkspace((s) => s.selectedDrawing);
  const practice = useWorkspace((s) => s.practice);
  const journal = useWorkspace((s) => s.journal);
  const candle = useActivePane((p) => p.replay?.last ?? null);
  const legend = useActivePane((p) => p.legend);
  const { position, orders, now } = useReplay();
  const [typedSize, setSize] = useState<string | null>(null);
  const [stop, setStop] = useState('');
  const [target, setTarget] = useState('');
  const [account, setAccount] = useState(false);
  const market = findSymbol(symbol)!;
  // A micro lot for currency pairs; one unit of anything priced per coin, share or ounce.
  const size = typedSize ?? (market.category === 'forex' ? '1000' : '1');
  const last = candle ?? legend.candle;
  const precision = market.precision;

  // The position tool that is selected, else the newest one on this market.
  const tools = (drawings ?? []).filter((d) => isPosition(d.type) && !d.hidden);
  const tool = tools.find((d) => d.id === selected) ?? tools.at(-1) ?? null;
  const fromTool = tool && last ? orderFromTool(tool, last.close) : null;

  const refuse = (reason: string | null) => reason && useWorkspace.getState().notify(reason);
  const order = (side: 'long' | 'short') => {
    if (!last) return;
    const level = (v: string) => (v.trim() === '' ? null : Number(v));
    refuse(useReplay.getState().open({ side, size: Number(size), stop: level(stop), target: level(target) }, symbol, last));
  };
  const place = () => {
    if (!last || !fromTool) return;
    const { kind, ...levels } = fromTool;
    refuse(useReplay.getState().open({ ...levels, size: Number(size) }, symbol, last));
  };

  const open = position?.symbol === symbol && last ? openProfit(position, last.close) : null;
  const balance = practice.capital + practiceProfit(journal, practice.epoch);
  const equity = position ? (open === null ? null : balance + open) : balance;
  const signed = (v: number) => `${v >= 0 ? '+' : '−'}${money(Math.abs(v))}`;
  const kindLabel = (side: string, kind: string) => `${side === 'long' ? 'Buy' : 'Sell'} ${kind}`;
  const price = (v: number, symbolId = symbol) => formatPrice(v, findSymbol(symbolId)?.precision ?? precision);

  return (
    <>
      <span className="text-[11px] text-mute" data-testid="replay-time">{formatTime(now, timezone, false)}</span>
      <span aria-hidden className="mx-1 h-5 w-px bg-line" />
      <button type="button" className="btn !h-8 gap-1.5" data-tip="Practice account: balance, equity and reset" onClick={() => setAccount(true)}>
        <span className="text-mute">Balance</span> <span data-testid="replay-balance">{money(balance)}</span>
        {equity !== null && position && <><span className="text-mute">Equity</span> <span className={equity >= balance ? 'text-up' : 'text-down'}>{money(equity)}</span></>}
      </button>
      {position ? (
        <>
          <span className={position.side === 'long' ? 'text-up' : 'text-down'}>
            {position.side === 'long' ? 'Long' : 'Short'} {position.size} {tickerOf(position.symbol)} @ {price(position.entry, position.symbol)}
          </span>
          {open !== null && <span className={open >= 0 ? 'text-up' : 'text-down'}>{signed(open)}</span>}
          <button type="button" className="btn" disabled={open === null || !last} onClick={() => last && useReplay.getState().close(last.close)}>
            Close trade
          </button>
        </>
      ) : (
        <>
          <input aria-label="Trade size" inputMode="decimal" data-tip="Size in units" className="field !h-8 !w-20" value={size} onChange={(e) => setSize(e.target.value)} />
          <input aria-label="Stop loss" inputMode="decimal" placeholder="Stop" className="field !h-8 !w-24" value={stop} onChange={(e) => setStop(e.target.value)} />
          <input aria-label="Take profit" inputMode="decimal" placeholder="Target" className="field !h-8 !w-24" value={target} onChange={(e) => setTarget(e.target.value)} />
          <button type="button" className="btn !border-up !text-up" onClick={() => order('long')}>Buy</button>
          <button type="button" className="btn !border-down !text-down" onClick={() => order('short')}>Sell</button>
        </>
      )}
      {!position && (fromTool ? (
        <button type="button" className={`btn ${fromTool.side === 'long' ? '!border-up !text-up' : '!border-down !text-down'}`}
          data-tip="Entry, stop and target are read from the selected position tool. Stop and target are copied when the order is placed." onClick={place}>
          {fromTool.kind === 'market' ? `${fromTool.side === 'long' ? 'Buy' : 'Sell'} at market` : `Place ${kindLabel(fromTool.side, fromTool.kind).toLowerCase()}`} @ {price(fromTool.price)}
        </button>
      ) : (
        <span className="text-[11px] text-mute">Draw a Long or Short position tool to place a limit or stop order from it.</span>
      ))}
      {orders.map((o) => (
        <span key={o.id} className="flex items-center gap-1 rounded border border-line px-1.5 py-0.5 text-[11px]">
          <span className={o.side === 'long' ? 'text-up' : 'text-down'}>{kindLabel(o.side, o.kind)}</span>
          {tickerOf(o.symbol)} @ {price(o.price, o.symbol)}
          <button type="button" aria-label={`Cancel ${kindLabel(o.side, o.kind).toLowerCase()} order at ${price(o.price, o.symbol)}`} data-tip="Cancel order"
            className="cursor-pointer text-mute hover:text-ink" onClick={() => useReplay.getState().cancelOrder(o.id)}>
            <X size={12} />
          </button>
        </span>
      ))}
      {account && <PracticeAccountDialog onClose={() => setAccount(false)} />}
    </>
  );
}

export function ReplayBar() {
  const status = useReplay((s) => s.status);
  const playing = useReplay((s) => s.playing);
  const speed = useReplay((s) => s.speed);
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
      className={`flex flex-wrap items-center gap-1.5 bg-panel px-2 py-1 ${
        placement ? 'absolute z-20 w-max max-w-[calc(100%-1rem)] rounded-lg border border-line shadow-xl shadow-black/30' : 'shrink-0 border-t border-line'}`}>
      <button type="button" data-drag-handle aria-label="Move replay bar (drag, or use the arrow keys)"
        className="flex h-8 w-4 shrink-0 cursor-move touch-none items-center justify-center text-mute hover:text-ink">
        <GripVertical size={16} />
      </button>
      {status === 'picking' ? (
        <StartPicker />
      ) : (
        <>
          <IconButton label="Choose another start" onClick={() => useReplay.getState().pick()}><span className="px-1 text-xs">Start…</span></IconButton>
          <IconButton label="Step back" onClick={() => void stepReplay(-1)}><SkipBack size={20} strokeWidth={1.6} /></IconButton>
          <IconButton label={playing ? 'Pause (Shift+↓)' : 'Play (Shift+↓)'} onClick={togglePlay}>{playing ? <Pause size={20} strokeWidth={1.6} /> : <Play size={20} strokeWidth={1.6} />}</IconButton>
          <IconButton label="Step forward (Shift+→)" onClick={() => void stepReplay(1)}><SkipForward size={20} strokeWidth={1.6} /></IconButton>
          <Select label="Replay speed" className="!w-28" value={speed} options={REPLAY_SPEEDS.map((s) => ({ value: s.ms, label: s.label }))}
            onChange={(ms) => useReplay.setState({ speed: ms })} />
          <Practice />
        </>
      )}
      <span className="flex-1" />
      {placement && <IconButton label="Dock replay bar" onClick={reset}><PanelBottom size={18} /></IconButton>}
      {status === 'on' && (
        <IconButton label="Save replay and exit (continue later)" data-tip="Save this replay and exit. Resume it from the Replay button"
          onClick={() => { if (useReplay.getState().saveAndExit()) useWorkspace.getState().notify('Replay saved. Press Replay to resume it.'); }}>
          <Save size={19} strokeWidth={1.6} />
        </IconButton>
      )}
      <IconButton label="Exit replay" onClick={() => useReplay.getState().exit()}><X size={20} /></IconButton>
    </div>
  );
}
