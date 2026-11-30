'use client';

import { Download, Play } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { formatPrice, formatTime } from '@/chart/format';
import { download } from '@/lib/export';
import { fetchCandles } from '@/lib/feed/api';
import { mergeCandles } from '@/lib/market/candles';
import { pipSize } from '@/lib/market/pips';
import { findSymbol, tickerOf } from '@/lib/market/symbols';
import type { Candle } from '@/lib/market/types';
import { ScriptWorker } from '@/lib/script/client';
import { computeMetrics, tradesToCsv } from '@/lib/script/metrics';
import type { RunSuccess } from '@/lib/script/run';
import { useReplay } from '@/store/replay';
import { activePane } from '@/store/runtime';
import { brokerSettings, EMPTY_FORM, useTester, type TesterForm, type TesterRun } from '@/store/tester';
import { useWorkspace } from '@/store/workspace';
import { chartRequest, isStrategySource } from './context';
import { LineChart } from './LineChart';

const MAX_BARS = 20_000;

/**
 * Chart bars, extended with any older history loaded for the same market.
 * Nothing newer than the chart is used, so a replaying chart never tests its future.
 */
function testBars(key: string, chart: Candle[]): Candle[] {
  const history = useTester.getState().history;
  if (!history || history.key !== key || !chart.length) return chart;
  const last = chart[chart.length - 1].time;
  const known = history.candles.filter((c) => c.time <= last);
  // Joining is only safe while the two ranges overlap; otherwise there would be a hole.
  const end = known[known.length - 1]?.time;
  return end !== undefined && chart[0].time <= end ? mergeCandles(known, chart).slice(-MAX_BARS) : chart;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-0.5">
      <span className="text-[11px] text-mute">{label}</span>
      {children}
    </label>
  );
}

function Settings({ pip, quote }: { pip: number; quote: string }) {
  const form = useTester((s) => s.form);
  const patch = useTester.getState().patch;
  const number = (key: keyof TesterForm, label: string, placeholder = 'Script') => (
    <Field label={label}>
      <input className="field !h-7" type="number" min="0" step="any" placeholder={placeholder} value={form[key]}
        onChange={(e) => patch({ [key]: e.target.value })} />
    </Field>
  );
  const unit = pip ? 'pips' : quote;
  const sizeLabel = { '': 'Size', percent: 'Equity %', risk: 'Risk %', lots: 'Lots', fixed: 'Units' }[form.sizing];
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-6">
      {number('capital', 'Initial capital', '10000')}
      <Field label="Order size">
        <select className="field !h-7" value={form.sizing} onChange={(e) => patch({ sizing: e.target.value as TesterForm['sizing'], sizeValue: '' })}>
          <option value="">Script default</option>
          <option value="percent">Percent of equity</option>
          <option value="risk">Risk % per trade</option>
          <option value="lots">Fixed lots</option>
          <option value="fixed">Fixed units</option>
        </select>
      </Field>
      {number('sizeValue', sizeLabel)}
      <Field label="Commission">
        <select className="field !h-7" value={form.commissionType} onChange={(e) => patch({ commissionType: e.target.value as TesterForm['commissionType'] })}>
          <option value="">Script default</option>
          <option value="percent">% of value</option>
          <option value="unit">Per unit</option>
          <option value="order">Per order</option>
        </select>
      </Field>
      {number('commission', 'Commission value')}
      {number('spread', `Spread (${unit})`, '0')}
      {number('slippage', `Slippage (${unit})`, '0')}
      {number('leverage', 'Leverage (x:1)', '100')}
      {number('pyramiding', 'Max entries', 'Script')}
      <Field label="From (UTC)">
        <input className="field !h-7" type="date" value={form.from} onChange={(e) => patch({ from: e.target.value })} />
      </Field>
      <Field label="To (UTC)">
        <input className="field !h-7" type="date" value={form.to} onChange={(e) => patch({ to: e.target.value })} />
      </Field>
      <button type="button" className="btn !h-7 self-end" onClick={() => useTester.setState({ form: EMPTY_FORM })}>Reset settings</button>
    </div>
  );
}

function Results({ run, outcome }: { run: TesterRun; outcome: RunSuccess }) {
  const [tab, setTab] = useState<'overview' | 'trades' | 'log'>('overview');
  const strategy = outcome.strategy!;
  const market = findSymbol(run.symbol)!;
  const timezone = useWorkspace((s) => s.chart.settings.timezone);
  const daily = /[DWM]$/.test(run.timeframe);
  const m = computeMetrics(strategy.trades, strategy.equity, strategy.settings.initialCapital, market.category === 'crypto' ? 365 : 252);
  const money = (v: number | null) => (v === null ? '—' : `${v.toLocaleString('en', { maximumFractionDigits: 2, minimumFractionDigits: 2 })} ${strategy.quote}`);
  const ratio = (v: number | null, suffix = '') => (v === null ? '—' : `${v.toFixed(2)}${suffix}`);
  const time = (t: number) => formatTime(t, timezone, daily);
  const stats: Array<[string, string, number?]> = [
    ['Net profit', `${money(m.netProfit)} (${m.netPercent.toFixed(2)}%)`, m.netProfit],
    ['Total trades', String(m.totalTrades)],
    ['Win rate', ratio(m.winRate, '%')],
    ['Profit factor', ratio(m.profitFactor)],
    ['Max drawdown', `${money(m.maxDrawdown)} (${m.maxDrawdownPercent.toFixed(2)}%)`, m.maxDrawdown ? -1 : undefined],
    ['Sharpe ratio', ratio(m.sharpe)],
    ['Sortino ratio', ratio(m.sortino)],
    ['Average trade', money(m.averageTrade), m.averageTrade ?? undefined],
    ['Gross profit', money(m.grossProfit)],
    ['Gross loss', money(m.grossLoss)],
    ['Average win', money(m.averageWin)],
    ['Average loss', money(m.averageLoss)],
    ['Win / loss ratio', ratio(m.payoffRatio)],
    ['Largest win', money(m.largestWin)],
    ['Largest loss', money(m.largestLoss)],
    ['Commission paid', money(m.commission)],
  ];
  const shown = strategy.trades.slice(-500).reverse();

  return (
    <div>
      <div className="flex items-center gap-1 border-b border-line">
        {([['overview', 'Overview'], ['trades', `Trades (${strategy.trades.length})`], ['log', 'Notes']] as const).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}
            className={`px-2.5 py-1 ${tab === id ? 'border-b-2 border-accent text-accent' : 'text-mute'}`}>{label}</button>
        ))}
        <button type="button" className="btn ml-auto !h-6" disabled={!strategy.trades.length}
          onClick={() => download(new Blob([tradesToCsv(strategy.trades)], { type: 'text/csv' }), `${tickerOf(run.symbol)}-${run.timeframe}-trades.csv`)}>
          <Download size={12} /> CSV
        </button>
      </div>
      {tab === 'overview' && (
        <div className="space-y-3 py-2">
          {!strategy.trades.length && <p className="text-accent">No trades were made on this data.</p>}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4 xl:grid-cols-8">
            {stats.map(([label, value, sign]) => (
              <div key={label}>
                <dt className="text-[11px] text-mute">{label}</dt>
                <dd className={`font-semibold ${sign === undefined || sign === 0 ? '' : sign > 0 ? 'text-up' : 'text-down'}`}>{value}</dd>
              </div>
            ))}
          </dl>
          <div className="grid gap-4 lg:grid-cols-2">
            <LineChart label="Equity" color="var(--accent)" points={strategy.equity.map((p) => ({ time: p.time, value: p.equity }))} format={money} />
            <LineChart label="Drawdown" color="var(--down)" points={m.drawdown.map((p) => ({ time: p.time, value: p.percent }))} format={(v) => `${v.toFixed(2)}%`} />
          </div>
        </div>
      )}
      {tab === 'trades' && (
        <div className="overflow-x-auto py-1">
          {strategy.trades.length > shown.length && <p className="text-mute">Showing the latest {shown.length}. The CSV has all of them.</p>}
          <table className="w-full min-w-[46rem] text-left text-xs">
            <thead className="text-mute">
              <tr>{['#', 'Side', 'Entry', 'Entry price', 'Exit', 'Exit price', 'Size', 'Profit', '%', 'Exit by'].map((h) => <th key={h} className="px-1.5 py-1 font-medium">{h}</th>)}</tr>
            </thead>
            <tbody>
              {shown.map((t) => (
                <tr key={t.id} className="border-t border-line/60">
                  <td className="px-1.5 py-0.5">{t.id}</td>
                  <td className="px-1.5">{t.side === 'long' ? 'Long' : 'Short'}</td>
                  <td className="px-1.5">{time(t.entryTime)}</td>
                  <td className="px-1.5">{formatPrice(t.entryPrice, market.precision)}</td>
                  <td className="px-1.5">{time(t.exitTime)}</td>
                  <td className="px-1.5">{formatPrice(t.exitPrice, market.precision)}</td>
                  <td className="px-1.5">{Number(t.qty.toFixed(4))}</td>
                  <td className={`px-1.5 ${t.pnl >= 0 ? 'text-up' : 'text-down'}`}>{t.pnl.toFixed(2)}</td>
                  <td className="px-1.5">{t.pnlPercent.toFixed(2)}</td>
                  <td className="px-1.5 text-mute">{{ stop: 'Stop', target: 'Target', trail: 'Trailing stop', close: 'Close order', reverse: 'Reversal', end: 'End of test' }[t.reason]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {tab === 'log' && (
        <div className="space-y-1 py-2 text-xs">
          {outcome.warnings.map((w) => <p key={w} className="text-accent">{w}</p>)}
          {outcome.logs.map((line, i) => <p key={i} className="font-mono">{line}</p>)}
          <p className="text-mute">
            How fills work: market orders fill at the next bar’s open. If one bar reaches both stop and target, the stop is
            assumed first. A position opened mid-bar cannot take profit on that bar. Swaps, partial fills and tick-level price
            paths are not simulated. Drawdown is measured at bar closes. Past results do not predict future results.
          </p>
        </div>
      )}
    </div>
  );
}

export function StrategyTester() {
  const scripts = useWorkspace((s) => s.scripts);
  const symbol = useWorkspace((s) => s.chart.symbol);
  const timeframe = useWorkspace((s) => s.chart.timeframe);
  const { scriptId, run, history } = useTester();
  const [busy, setBusy] = useState<'run' | 'history' | null>(null);
  const [message, setMessage] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(true);
  const worker = useRef<ScriptWorker | null>(null);
  useEffect(() => () => {
    worker.current?.dispose();
    worker.current = null;
  }, []);

  const strategies = scripts.filter((s) => isStrategySource(s.source));
  const script = strategies.find((s) => s.id === scriptId) ?? strategies[0];
  const market = findSymbol(symbol)!;
  const key = `${symbol}|${timeframe}`;
  const loaded = history?.key === key ? history : null;
  // During replay, results that used bars after the replay time stay hidden.
  const replayTime = useReplay((s) => (s.status === 'on' ? s.now : Infinity));
  const current = run && run.symbol === symbol && run.timeframe === timeframe && run.scriptId === script?.id && run.last <= replayTime ? run : null;

  const start = async () => {
    if (!script) return;
    const request = chartRequest();
    const candles = testBars(key, request.candles);
    if (!candles.length) return setMessage('The chart has no completed bars yet.');
    setMessage('');
    setBusy('run');
    const instance = useWorkspace.getState().chart.scripts.find((i) => i.scriptId === script.id);
    worker.current ??= new ScriptWorker(15_000);
    const result = await worker.current.run({
      ...request, candles, source: script.source, inputs: instance?.inputs ?? {},
      broker: brokerSettings(useTester.getState().form, pipSize(market)),
    });
    setBusy(null);
    useTester.setState({
      run: { result, scriptId: script.id, symbol, timeframe, bars: candles.length, first: candles[0].time, last: candles[candles.length - 1].time },
    });
    if (result.ok) setSettingsOpen(false);
  };

  const more = async () => {
    const base = testBars(key, chartRequest().candles);
    if (!base.length) return setMessage('The chart has no completed bars yet.');
    setBusy('history');
    setMessage('');
    try {
      const page = await fetchCandles({
        symbol, timeframe, limit: Math.min(2000, MAX_BARS - base.length), before: base[0].time,
      });
      const older = page.candles.filter((c) => c.time < base[0].time);
      useTester.setState({ history: { key, candles: older.concat(base), complete: !page.hasMore || !older.length } });
      if (!older.length) setMessage('The data source has no older bars.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not load history');
    }
    setBusy(null);
  };

  if (!script) {
    return (
      <div className="p-3 text-mute">
        <p>No saved strategy yet. In the Script editor, choose New, pick a strategy template and save it.</p>
        <button type="button" className="btn mt-2" onClick={() => useWorkspace.getState().setPanels({ bottomTab: 'editor' })}>Open the Script editor</button>
      </div>
    );
  }

  const count = loaded?.candles.length ?? null;
  return (
    <div className="space-y-2 p-2">
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Strategy" className="field !h-7 !w-52" value={script.id} onChange={(e) => useTester.setState({ scriptId: e.target.value })}>
          {strategies.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <button type="button" className="btn btn-primary !h-7" onClick={() => void start()} disabled={busy !== null}>
          <Play size={13} /> {busy === 'run' ? 'Testing…' : 'Run backtest'}
        </button>
        <button type="button" className="btn !h-7" onClick={() => void more()} disabled={busy !== null || loaded?.complete || (count ?? 0) >= MAX_BARS}>
          {busy === 'history' ? 'Loading…' : 'Load more history'}
        </button>
        <button type="button" className="btn !h-7" aria-expanded={settingsOpen} onClick={() => setSettingsOpen(!settingsOpen)}>Settings</button>
        <span className="text-xs text-mute">
          {tickerOf(symbol)} {timeframe}{count !== null && ` · ${count.toLocaleString()} bars loaded`}
          {current && ` · tested ${current.bars.toLocaleString()} bars, ${new Date(current.first * 1000).toISOString().slice(0, 10)} to ${new Date(current.last * 1000).toISOString().slice(0, 10)}`}
        </span>
      </div>
      {settingsOpen && <Settings pip={pipSize(market)} quote={symbol.slice(-3)} />}
      {message && <p role="alert" className="text-down">{message}</p>}
      {current && !current.result.ok && <p role="alert" className="text-down">Line {current.result.error.line}: {current.result.error.message}</p>}
      {current?.result.ok && current.result.strategy && <Results run={current} outcome={current.result} />}
      {!current && <p className="text-xs text-mute">Run the backtest to see results for this strategy on {tickerOf(symbol)} {timeframe}. Only completed bars are used.</p>}
    </div>
  );
}
