'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatCompact, formatPrice } from '@/chart/format';
import { CATEGORY_LABELS, findSymbol, SOURCE_NAMES, SOURCE_ORDER, SYMBOLS, tickerOf } from '@/lib/market/symbols';
import type { ProviderId } from '@/lib/market/types';
import { fetchProviderStatus } from '@/lib/feed/api';
import { requireTimeframe, timeframeLabel } from '@/lib/market/timeframes';
import { ScriptWorker } from '@/lib/script/client';
import { scanMarkets } from '@/lib/screener/scan';
import { FIELDS, passes, PRESETS, ratingLabel, type Field, type Filter } from '@/lib/screener/screen';
import { useRuntime } from '@/store/runtime';
import { useScreener, type ScreenRow, type ScreenUniverse } from '@/store/screener';
import { useWorkspace } from '@/store/workspace';
import { Dialog } from '@/components/ui/Dialog';
import { IconButton } from '@/components/ui/IconButton';

const TIMEFRAMES = ['5m', '15m', '1h', '4h', '1D', '1W', '1M'];

type Column = 'symbol' | Field;
const COLUMNS: Array<{ id: Column; label: string }> = [
  { id: 'symbol', label: 'Market' }, { id: 'price', label: 'Price' }, { id: 'change', label: 'Change' },
  { id: 'rsi', label: 'RSI' }, { id: 'atr', label: 'ATR %' }, { id: 'sma50', label: 'vs SMA 50' },
  { id: 'sma200', label: 'vs SMA 200' }, { id: 'macd', label: 'MACD' }, { id: 'volume', label: 'Volume' }, { id: 'rating', label: 'Rating' },
];

/** The markets to scan. "preferred" takes each once, from the first broker that can serve it. */
function symbolsFor(universe: ScreenUniverse, source: ProviderId | 'preferred', usable: ProviderId[]): string[] {
  if (universe === 'watchlist') {
    const { watchlists, activeWatchlist } = useWorkspace.getState();
    return watchlists.find((w) => w.name === activeWatchlist)?.symbols ?? [];
  }
  const taken = new Set<string>();
  return SYMBOLS.filter((s) => {
    if (universe !== 'all' && s.category !== universe) return false;
    if (source !== 'preferred') return s.source === source;
    if (!usable.includes(s.source) || taken.has(s.ticker)) return false;
    taken.add(s.ticker);
    return true;
  }).map((s) => s.id);
}

export function Screener() {
  const { universe, timeframe, source, filters, scriptId, scriptCondition, scan } = useScreener();
  const status = useQuery({ queryKey: ['provider-status'], queryFn: fetchProviderStatus, staleTime: 60_000 });
  const usable = status.data?.providers.filter((p) => p.configured && !p.blocked).map((p) => p.id) ?? ['binance', 'deriv'];
  const scripts = useWorkspace((s) => s.scripts);
  const [progress, setProgress] = useState<{ done: number; total: number; waiting: boolean } | null>(null);
  const [sort, setSort] = useState<{ column: Column; down: boolean }>({ column: 'change', down: true });
  const [titles, setTitles] = useState<string[]>([]);
  const abort = useRef<AbortController | null>(null);
  const worker = useRef<ScriptWorker | null>(null);
  const close = () => useRuntime.getState().open(null);
  useEffect(() => () => {
    abort.current?.abort();
    worker.current?.dispose();
    worker.current = null;
  }, []);

  const script = scripts.find((s) => s.id === scriptId);
  // Read the chosen script's alert conditions so one can be picked.
  useEffect(() => {
    setTitles([]);
    if (!script) return;
    const reader = new ScriptWorker();
    const bars = Array.from({ length: 50 }, (_, i) => ({ time: i * 3600, open: 1, high: 2, low: 0.5, close: 1, volume: 1 }));
    void reader.run({ source: script.source, inputs: {}, candles: bars, symbol: 'BINANCE:BTCUSD', timeframe: requireTimeframe('1h'), precision: 2, forexDay: false })
      .then((result) => {
        if (!result.ok) return;
        const found = result.alerts.map((a) => a.title);
        setTitles(found);
        if (!found.includes(useScreener.getState().scriptCondition)) useScreener.setState({ scriptCondition: found[0] ?? '' });
      });
    return () => reader.dispose();
  }, [script]);

  const useScript = Boolean(script && titles.includes(scriptCondition));
  const key = JSON.stringify([universe, timeframe, source, useScript ? [scriptId, scriptCondition, script?.updatedAt] : null]);
  const symbols = symbolsFor(universe, source, usable);

  const run = async () => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    const rows: ScreenRow[] = [];
    const failures: Array<{ symbol: string; reason: string }> = [];
    const publish = () => useScreener.setState({ scan: { key, rows: [...rows], failures: [...failures], at: Date.now() } });
    publish();
    setProgress({ done: 0, total: symbols.length, waiting: false });
    await scanMarkets({
      symbols, timeframe, signal: controller.signal,
      condition: useScript
        ? async (symbol, candles) => {
            const market = findSymbol(symbol)!;
            worker.current ??= new ScriptWorker();
            const result = await worker.current.run({
              source: script!.source, inputs: {}, candles, symbol, timeframe: requireTimeframe(timeframe),
              precision: market.precision, forexDay: market.category !== 'crypto' && market.category !== 'synthetics',
            });
            if (!result.ok) throw new Error(`Script error on line ${result.error.line}: ${result.error.message}`);
            const last = candles[candles.length - 1]?.time;
            return Boolean(result.alerts.find((a) => a.title === scriptCondition)?.times.includes(last));
          }
        : undefined,
      onRow: (row) => { rows.push(row); publish(); },
      onFailure: (symbol, reason) => { failures.push({ symbol, reason }); publish(); },
      onProgress: (done, waiting) => setProgress({ done, total: symbols.length, waiting }),
    });
    if (abort.current === controller) setProgress(null);
  };

  const stop = () => {
    abort.current?.abort();
    setProgress(null);
  };

  const current = scan?.key === key ? scan : null;
  const matching = (current?.rows ?? [])
    .filter((r) => passes(r.values, filters) && (!useScript || r.script))
    .sort((a, b) => {
      if (sort.column === 'symbol') return (sort.down ? -1 : 1) * tickerOf(a.symbol).localeCompare(tickerOf(b.symbol));
      const x = a.values[sort.column];
      const y = b.values[sort.column];
      // Missing values always sort last.
      if (!Number.isFinite(x)) return 1;
      if (!Number.isFinite(y)) return -1;
      return sort.down ? y - x : x - y;
    });

  const setFilter = (i: number, patch: Partial<Filter>) =>
    useScreener.setState({ filters: filters.map((f, k) => (k === i ? { ...f, ...patch } : f)) });
  const addFilter = (filter: Filter) => useScreener.setState({ filters: [...filters, { ...filter }] });

  const cell = (row: ScreenRow, id: Field) => {
    const v = row.values[id];
    if (!Number.isFinite(v)) return '—';
    if (id === 'price') return formatPrice(v, findSymbol(row.symbol)!.precision);
    if (id === 'volume') return formatCompact(v);
    if (id === 'rating') return ratingLabel(v);
    if (id === 'rsi') return v.toFixed(1);
    if (id === 'macd') return v > 0 ? 'Bullish' : v < 0 ? 'Bearish' : 'Flat';
    return `${v > 0 && id !== 'atr' ? '+' : ''}${v.toFixed(2)}%`;
  };
  const tone = (row: ScreenRow, id: Field) =>
    ['change', 'sma50', 'sma200', 'macd', 'rating'].includes(id) && Number.isFinite(row.values[id])
      ? row.values[id] > 0 ? 'text-up' : row.values[id] < 0 ? 'text-down' : ''
      : '';

  return (
    <Dialog title="Market screener" onClose={close} width="max-w-5xl">
      <div className="space-y-3 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Markets" className="field !w-44" value={universe} onChange={(e) => useScreener.setState({ universe: e.target.value as ScreenUniverse })}>
            <option value="watchlist">Current watchlist</option>
            {Object.entries(CATEGORY_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            <option value="all">All markets</option>
          </select>
          <select aria-label="Screener timeframe" className="field !w-24" value={timeframe} onChange={(e) => useScreener.setState({ timeframe: e.target.value })}>
            {TIMEFRAMES.map((tf) => <option key={tf} value={tf}>{timeframeLabel(tf)}</option>)}
          </select>
          {universe !== 'watchlist' && (
            <select aria-label="Broker" className="field !w-44" value={source} onChange={(e) => useScreener.setState({ source: e.target.value as ProviderId | 'preferred' })}>
              <option value="preferred">Any broker (once each)</option>
              {SOURCE_ORDER.map((id) => <option key={id} value={id}>{SOURCE_NAMES[id]}</option>)}
            </select>
          )}
          {progress
            ? <button type="button" className="btn" onClick={stop}>Stop</button>
            : <button type="button" className="btn btn-primary" disabled={!symbols.length} onClick={() => void run()}>Scan {symbols.length} markets</button>}
          <span role="status" className="text-mute">
            {progress ? `${progress.done} of ${progress.total}${progress.waiting ? ', waiting for a rate limit' : ''}` : current ? `Scanned ${new Date(current.at).toLocaleTimeString()}` : ''}
          </span>
        </div>

        <fieldset className="space-y-1.5">
          <legend className="mb-1 text-[11px] font-medium text-mute">Filters (all must match)</legend>
          {filters.map((f, i) => (
            <div key={i} className="flex flex-wrap items-center gap-1.5">
              <select aria-label="Filter field" className="field !w-56" value={f.field} onChange={(e) => setFilter(i, { field: e.target.value as Field })}>
                {Object.entries(FIELDS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
              <select aria-label="Filter operator" className="field !w-16" value={f.op} onChange={(e) => setFilter(i, { op: e.target.value as Filter['op'] })}>
                <option value=">">&gt;</option><option value="<">&lt;</option><option value="=">=</option>
              </select>
              <input aria-label="Filter value" type="number" step="any" className="field !w-28" value={Number.isFinite(f.value) ? f.value : ''}
                onChange={(e) => setFilter(i, { value: e.target.value === '' ? NaN : Number(e.target.value) })} />
              <IconButton label="Remove filter" onClick={() => useScreener.setState({ filters: filters.filter((_, k) => k !== i) })}><X size={14} /></IconButton>
            </div>
          ))}
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className="btn !h-7" onClick={() => addFilter({ field: 'price', op: '>', value: 0 })}><Plus size={13} /> Filter</button>
            {PRESETS.map((p) => <button key={p.name} type="button" className="btn !h-7 !font-normal" onClick={() => addFilter(p.filter)}>{p.name}</button>)}
          </div>
          {scripts.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-mute">Script condition</span>
              <select aria-label="Script for condition" className="field !w-48" value={script?.id ?? ''} onChange={(e) => useScreener.setState({ scriptId: e.target.value, scriptCondition: '' })}>
                <option value="">None</option>
                {scripts.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              {script && (titles.length ? (
                <select aria-label="Condition" className="field !w-48" value={scriptCondition} onChange={(e) => useScreener.setState({ scriptCondition: e.target.value })}>
                  {titles.map((t) => <option key={t}>{t}</option>)}
                </select>
              ) : <span className="text-mute">This script declares no alertcondition().</span>)}
            </div>
          )}
        </fieldset>

        {!current ? (
          <p className="text-mute">Choose markets and a timeframe, then scan. Filters apply instantly to the results.</p>
        ) : (
          <>
            <p><span className="font-semibold">{matching.length}</span> of {current.rows.length} markets match.</p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[50rem] text-right text-xs">
                <thead className="text-mute">
                  <tr>
                    {COLUMNS.map((c) => (
                      <th key={c.id} aria-sort={sort.column === c.id ? (sort.down ? 'descending' : 'ascending') : 'none'} className="px-1.5 py-1 font-medium first:text-left">
                        <button type="button" className="inline-flex items-center gap-0.5" onClick={() => setSort({ column: c.id, down: sort.column === c.id ? !sort.down : c.id !== 'symbol' })}>
                          {c.label}{sort.column === c.id && (sort.down ? <ArrowDown size={11} /> : <ArrowUp size={11} />)}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {matching.map((row) => (
                    <tr key={row.symbol} className="border-t border-line/60 hover:bg-hover">
                      <td className="px-1.5 text-left">
                        <button type="button" className="py-1 font-semibold" title={`Open chart. Data: ${SOURCE_NAMES[row.source as ProviderId] ?? row.source}`}
                          onClick={() => { const w = useWorkspace.getState(); w.setSymbol(row.symbol); w.setTimeframe(timeframe); close(); }}>
                          {tickerOf(row.symbol)}
                          <span className="ml-1 text-[10px] font-normal text-mute">{SOURCE_NAMES[row.source as ProviderId]}</span>
                        </button>
                      </td>
                      {COLUMNS.slice(1).map((c) => <td key={c.id} className={`px-1.5 ${tone(row, c.id as Field)}`}>{cell(row, c.id as Field)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {current.failures.length > 0 && (
              <details>
                <summary className="cursor-pointer text-mute">{current.failures.length} market(s) had no data</summary>
                <ul className="mt-1 text-xs text-mute">{current.failures.map((f) => <li key={f.symbol}>{tickerOf(f.symbol)}: {f.reason}</li>)}</ul>
              </details>
            )}
          </>
        )}
        <p className="text-[11px] text-mute">
          Values use the newest bar, which may still be forming. The rating is this app’s own vote across moving averages,
          RSI, stochastic, MACD and momentum; it is not advice. Market capitalisation is not available from these data sources.
        </p>
      </div>
    </Dialog>
  );
}
