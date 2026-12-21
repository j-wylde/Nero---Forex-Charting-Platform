'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  analyzeTrades, calendarMonth, formatDuration, formatMoney, formatPercent, MONTH_LABELS, MONTH_NAMES, pnlByTimeOfDay,
  SESSION_KEYS, SESSION_LABELS, shiftMonth, WEEKDAY_LABELS, weeklyBreakdown as weeklyOf, type BoxStats, type GroupStats,
} from '@/lib/analytics/sessionStats';
import { runMonteCarlo } from '@/lib/analytics/monteCarlo';
import type { JournalEntry } from '@/lib/journal';
import { Bars, BoxPlot, Empty, LineChart, Radar, Scatter } from './charts';

const sign = (v: number) => (v > 0 ? 'text-up' : v < 0 ? 'text-down' : '');
const dash = (v: number | null, f: (n: number) => string) => (v === null ? '—' : f(v));
const num2 = (v: number) => v.toFixed(2);

function Card({ title, children, note }: { title: string; children: React.ReactNode; note?: string }) {
  return (
    <section className="rounded border border-line bg-panel p-3">
      <h3 className="mb-2 text-[12px] font-semibold">{title}</h3>
      {children}
      {note && <p className="mt-2 text-[11px] text-mute">{note}</p>}
    </section>
  );
}

function Toggle<T extends string>({ value, options, onChange, label }: { value: T; options: Array<[T, string]>; onChange: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="mb-2 inline-flex overflow-hidden rounded border border-line text-[11px]">
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}
          className={`cursor-pointer px-2 py-1 ${value === v ? 'bg-accent-soft text-ink' : 'text-mute hover:text-ink'}`}>{text}</button>
      ))}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line/60 py-1 last:border-0">
      <span className="text-mute">{label}</span><span className={`font-medium ${tone ?? ''}`}>{value}</span>
    </div>
  );
}

function Group({ title, g, winners }: { title: string; g: GroupStats; winners: boolean }) {
  const w = winners ? ['Total Winners', 'Avg Win Streak', 'Max Win Streak', 'Average Win %', 'Best Win %'] : ['Total Losers', 'Avg Loss Streak', 'Max Loss Streak', 'Average Loss %', 'Worst Loss %'];
  const tone = winners ? 'text-up' : 'text-down';
  return (
    <Card title={title}>
      <Stat label={w[0]} value={String(g.count)} />
      <Stat label="Avg Trade Duration" value={dash(g.avgDuration, formatDuration)} />
      <Stat label={w[1]} value={g.avgStreak.toFixed(1)} />
      <Stat label={w[2]} value={String(g.maxStreak)} />
      <Stat label={w[3]} value={dash(g.avgPercent, formatPercent)} tone={tone} />
      <Stat label={w[4]} value={dash(g.extremePercent, formatPercent)} tone={tone} />
    </Card>
  );
}

function BoxCard({ title, stats, format, note }: { title: string; stats: BoxStats | null; format: (v: number) => string; note: string }) {
  const [details, setDetails] = useState(false);
  return (
    <Card title={title} note={note}>
      {!stats ? <Empty text="Needs trades followed from their entry." /> : (
        <>
          <p className="text-lg font-semibold">{format(stats.mean)} <span className="text-[11px] font-normal text-mute">average of {stats.count}</span></p>
          <BoxPlot stats={stats} format={format} />
          <button type="button" className="cursor-pointer text-[11px] text-accent" aria-expanded={details} onClick={() => setDetails(!details)}>{details ? 'Hide' : 'Details'}</button>
          {details && (
            <div className="mt-1">
              <Stat label="Min" value={format(stats.min)} /><Stat label="Low (Q1)" value={format(stats.q1)} />
              <Stat label="Median" value={format(stats.median)} /><Stat label="High (Q3)" value={format(stats.q3)} /><Stat label="Max" value={format(stats.max)} />
            </div>
          )}
        </>
      )}
    </Card>
  );
}

function Calendar({ a }: { a: ReturnType<typeof analyzeTrades> }) {
  const [month, setMonth] = useState(a.latestMonth ?? { year: new Date().getUTCFullYear(), month: new Date().getUTCMonth() + 1 });
  const weeks = useMemo(() => calendarMonth(a.daily, month.year, month.month), [a.daily, month]);
  const breakdown = useMemo(() => weeklyOf(weeks), [weeks]);
  return (
    <div className="grid gap-3 lg:grid-cols-[2fr_1fr]">
      <Card title="Monthly P&L">
        <div className="mb-2 flex items-center gap-2">
          <button type="button" aria-label="Previous month" className="btn !h-7 !w-7 !p-0" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft size={14} /></button>
          <span className="min-w-32 text-center font-medium">{MONTH_NAMES[month.month - 1]} {month.year}</span>
          <button type="button" aria-label="Next month" className="btn !h-7 !w-7 !p-0" onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight size={14} /></button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-[10px] text-mute">{WEEKDAY_LABELS.map((d) => <span key={d} className="text-center">{d}</span>)}</div>
        <div className="mt-1 grid grid-cols-7 gap-1">
          {weeks.flat().map((c) => (
            <div key={c.key} className={`min-h-12 rounded border p-1 text-[10px] ${c.inMonth ? 'border-line' : 'border-transparent opacity-40'} ${c.stat ? (c.stat.profit >= 0 ? 'bg-up/15' : 'bg-down/15') : ''}`}>
              <div className="text-mute">{c.day}</div>
              {c.stat && <><div className={`font-medium ${sign(c.stat.profit)}`}>{formatMoney(c.stat.profit)}</div><div className="text-mute">{c.stat.trades} trade{c.stat.trades === 1 ? '' : 's'}</div></>}
            </div>
          ))}
        </div>
      </Card>
      <Card title={`P&L By Week – ${MONTH_NAMES[month.month - 1]} ${month.year}`}>
        {breakdown.weeks.map((w) => <Stat key={w.label} label={`${w.label} · ${w.trades} trade${w.trades === 1 ? '' : 's'}`} value={formatMoney(w.profit)} tone={sign(w.profit)} />)}
        <Stat label={`Monthly Total · ${breakdown.total.trades}`} value={formatMoney(breakdown.total.profit)} tone={sign(breakdown.total.profit)} />
      </Card>
    </div>
  );
}

function Monte({ a }: { a: ReturnType<typeof analyzeTrades> }) {
  const winners = a.winners.avgPercent;
  const defaults = { sims: '50', trades: String(Math.max(a.trades.length, 20)), balance: String(a.capital), win: a.overview.winRate === null ? '50' : a.overview.winRate.toFixed(1),
    gain: winners === null ? '1' : winners.toFixed(2), loss: a.losers.avgPercent === null ? '1' : Math.abs(a.losers.avgPercent).toFixed(2) };
  const [f, setF] = useState(defaults);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const result = useMemo(() => runMonteCarlo({ simulations: Number(f.sims), tradesPerSim: Number(f.trades), startBalance: Number(f.balance), winRate: Number(f.win), avgGain: Number(f.gain), avgLoss: Number(f.loss), seed: 7 }),
    [f]);
  const pct = (v: number) => `${((v / (Number(f.balance) || 1) - 1) * 100).toFixed(1)}%`;
  const fields: Array<[keyof typeof f, string]> = [['sims', 'No. Simulations'], ['trades', 'Trades Per Sim'], ['balance', 'Start balance'], ['win', 'Win Rate %'], ['gain', 'Avg Gain %'], ['loss', 'Avg Loss %']];
  const shown = result.paths.slice(0, 50);
  const tiles: Array<[string, string]> = [
    ['Trades / Sim', String(result.tradesPerSim)], ['Avg Final Balance', `${formatMoney(result.avgFinal)} (${pct(result.avgFinal)})`],
    ['Median Final Balance', `${formatMoney(result.medianFinal)} (${pct(result.medianFinal)})`], ['Max Final Balance', `${formatMoney(result.maxFinal)} (${pct(result.maxFinal)})`],
    ['Min Final Balance', `${formatMoney(result.minFinal)} (${pct(result.minFinal)})`], ['Avg Max Drawdown', formatPercent(result.avgMaxDrawdown)],
    ['Worst Drawdown', formatPercent(result.worstDrawdown)], ['Max Win Streak', String(result.maxWinStreak)], ['Max Loss Streak', String(result.maxLossStreak)],
    ['Avg R:R', dash(result.avgRr, num2)],
  ];
  return (
    <Card title="Monte Carlo simulation" note="A simulation, not a record: it replays random sequences of trades with the win rate and average gain and loss below, which start from this session's own numbers. Each trade changes the balance by a percentage. The same inputs always give the same paths.">
      <div className="mb-3 flex flex-wrap items-end gap-2">
        {fields.map(([k, label]) => (
          <label key={k} className="flex flex-col gap-0.5 text-[11px] text-mute">{label}
            <input className="field !h-8 !w-28" inputMode="decimal" value={f[k]} onChange={set(k)} />
          </label>
        ))}
        <button type="button" className="btn" onClick={() => setF(defaults)}>Reset values</button>
      </div>
      <PathsChart paths={shown.map((p) => p.values)} />
      <div className="mt-3 grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">{tiles.map(([l, v]) => <Stat key={l} label={l} value={v} />)}</div>
    </Card>
  );
}

function PathsChart({ paths }: { paths: number[][] }) {
  const all = paths.flat();
  const min = Math.min(...all);
  const max = Math.max(...all);
  const n = paths[0].length - 1 || 1;
  const x = (i: number) => 52 + (i / n) * (560 - 64);
  const y = (v: number) => 194 - ((v - min) / (max - min || 1)) * 178;
  return (
    <svg role="img" aria-label="Simulated balance paths" viewBox="0 0 560 220" className="h-auto w-full text-mute">
      {[min, (min + max) / 2, max].map((t) => <g key={t}><line x1="52" x2="548" y1={y(t)} y2={y(t)} stroke="currentColor" opacity="0.15" /><text x="46" y={y(t) + 3} textAnchor="end" fontSize="10" fill="currentColor">{Math.round(t)}</text></g>)}
      {paths.map((p, k) => <path key={k} d={p.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')} fill="none" stroke="var(--accent)" strokeWidth="1" opacity="0.35" />)}
    </svg>
  );
}

export interface SessionAnalyticsProps { entries: JournalEntry[]; capital: number; missed?: number; timeZone?: string }

/** The breakdown of one set of trades: overview, sessions, excursions, time and day, calendar, months and a simulation. */
export function SessionAnalytics({ entries, capital, missed = 0, timeZone = 'UTC' }: SessionAnalyticsProps) {
  const a = useMemo(() => analyzeTrades({ entries, capital, missed, timeZone }), [entries, capital, missed, timeZone]);
  const [curve, setCurve] = useState<'even' | 'date'>('even');
  const [step, setStep] = useState<'30' | '60'>('60');
  const [dayMode, setDayMode] = useState<'separate' | 'total'>('total');
  const [monthMode, setMonthMode] = useState<'percent' | 'profit' | 'all'>('percent');
  const [open, setOpen] = useState<Record<number, boolean>>({});
  if (a.empty) return <Empty height="h-48" text="No closed trades in this selection yet. Close a trade in replay to see the breakdown." />;

  const o = a.overview;
  const sessionRadar = (pick: (s: (typeof a.sessions)['ldn']) => number | null, text: (v: number | null) => string, label: string) => (
    <Card title={label}><Radar label={label} axes={SESSION_KEYS.map((k) => ({ label: SESSION_LABELS[k], value: pick(a.sessions[k]), text: text(pick(a.sessions[k])) }))} /></Card>
  );
  const buckets = pnlByTimeOfDay(a.trades, Number(step) as 30 | 60).filter((b) => b.trades > 0 || Number(step) === 60);
  const dayItems = a.weekdays.filter((d) => d.day >= 1 && d.day <= 5 || d.trades > 0);
  const cellText = (c: { profit: number; percent: number } | null) => (!c ? '' : monthMode === 'percent' ? formatPercent(c.percent) : monthMode === 'profit' ? formatMoney(c.profit) : `${formatPercent(c.percent)} · ${formatMoney(c.profit)}`);

  return (
    <div className="flex flex-col gap-3 text-[12px]">
      <Card title="P&L over time">
        <Toggle label="X axis" value={curve} onChange={setCurve} options={[['even', 'Even'], ['date', 'Date']]} />
        <LineChart label="Cumulative profit and loss" format={formatMoney} points={a.curve.map((p) => ({ x: curve === 'even' ? p.n : p.t, y: p.value }))} />
      </Card>

      <div className="grid gap-3 md:grid-cols-3">
        <Card title="Overview">
          <Stat label="Total Trades" value={String(o.total)} />
          <Stat label="Taken / Missed Trades" value={`${o.taken} / ${o.missed}`} />
          <Stat label="Average RR" value={dash(o.avgPlannedRr, num2)} />
          <Stat label="Average Trade Duration" value={dash(o.avgDuration, formatDuration)} />
          <Stat label="Win Rate" value={dash(o.winRate, formatPercent)} />
          <Stat label="Average Profit/Loss" value={dash(o.avgProfit, formatMoney)} tone={o.avgProfit ? sign(o.avgProfit) : ''} />
        </Card>
        <Group title="Winning Trades" g={a.winners} winners />
        <Group title="Losing Trades" g={a.losers} winners={false} />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {sessionRadar((s) => (s.profit > 0 ? s.profit : s.trades ? 0 : null), (v) => formatMoney(v ?? 0), 'Profit By Session')}
        {sessionRadar((s) => s.winRate, (v) => dash(v, formatPercent), 'Win Rate By Session')}
        {sessionRadar((s) => s.trades, (v) => String(v ?? 0), 'Trades By Session')}
        {sessionRadar((s) => s.avgMfeR, (v) => dash(v, num2), 'Avg Profitable RR')}
      </div>
      <p className="-mt-2 text-[11px] text-mute">Sessions by the time a trade opened, in UTC: London 07:00 to 12:00, New York 12:00 to 17:00, every other hour “Other”.</p>

      <div className="grid gap-3 md:grid-cols-3">
        <BoxCard title="Drawdown Stats" stats={a.drawdown} format={formatPercent} note="Worst move against each trade before it closed, as a percentage of the entry price." />
        <BoxCard title="Max Potential Profit Stats" stats={a.potentialProfit} format={formatPercent} note="Best move in favour of each trade before it closed, as a percentage of the entry price." />
        <BoxCard title="Profitable RR Stats" stats={a.profitableRr} format={(v) => `${v.toFixed(2)}R`} note="Best move in favour, in multiples of the initial risk (needs a stop loss)." />
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Card title="P&L By Time" note="By the time of day trades opened, in the chart's time zone.">
          <Toggle label="Bucket size" value={step} onChange={setStep} options={[['30', '30 Minutes'], ['60', '1 Hour']]} />
          <Bars label="Profit by time of day" format={formatMoney} items={buckets.map((b) => ({ label: b.label, value: b.profit, note: `${b.trades} trades` }))} />
        </Card>
        <Card title="P&L By Day">
          <Toggle label="Weekday view" value={dayMode} onChange={setDayMode} options={[['separate', 'Separate'], ['total', 'Total']]} />
          {dayMode === 'total'
            ? <Bars label="Net profit by weekday" format={formatMoney} items={dayItems.map((d) => ({ label: d.label, value: d.net, note: `${d.trades} trades` }))} />
            : <Bars label="Gross profit and loss by weekday" format={formatMoney} items={dayItems.flatMap((d) => [{ label: `${d.label} +`, value: d.grossProfit }, { label: `${d.label} −`, value: d.grossLoss }])} />}
        </Card>
        <Card title="Profit by Time Held">
          <Scatter label="Profit by time held" xLabel="Held" xFormat={(v) => formatDuration(v)} yFormat={formatMoney}
            points={a.trades.flatMap((t) => (t.durationSec === null ? [] : [{ x: t.durationSec, y: t.profit }]))} />
        </Card>
        <Card title="Trade Distribution by Day">
          <Bars label="Trades by weekday" signed={false} format={(v) => String(v)} items={dayItems.map((d) => ({ label: d.label, value: d.trades }))} />
        </Card>
      </div>

      <Calendar a={a} />

      <Card title="Percentage Profit by Month" note="Each percentage is the month's profit over the balance at the start of its first trading day.">
        <Toggle label="Cell content" value={monthMode} onChange={setMonthMode} options={[['percent', 'Percent'], ['profit', 'Profit'], ['all', 'All']]} />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-[11px]">
            <thead><tr className="text-mute"><th className="p-1 text-left">Year</th>{MONTH_LABELS.map((m) => <th key={m} className="p-1">{m}</th>)}<th className="p-1">YTD</th></tr></thead>
            <tbody>{a.years.map((y) => (
              <tr key={y.year} className="border-t border-line/60">
                <td className="p-1 font-medium">{y.year}</td>
                {[...y.months, y.ytd].map((c, i) => <td key={i} className={`p-1 text-center ${c ? sign(c.profit) : ''}`}>{cellText(c)}</td>)}
              </tr>))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Daily results by year">
        {a.years.map((y) => (
          <div key={y.year} className="mb-2">
            <button type="button" aria-expanded={open[y.year] ?? false} className="cursor-pointer font-medium" onClick={() => setOpen({ ...open, [y.year]: !open[y.year] })}>
              {open[y.year] ? '▾' : '▸'} {y.year} <span className={sign(y.ytd?.profit ?? 0)}>{y.ytd ? formatPercent(y.ytd.percent) : ''}</span>
            </button>
            {open[y.year] && (
              <div className="mt-1 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {MONTH_LABELS.map((m, i) => {
                  const days = a.daily.filter((d) => d.year === y.year && d.month === i + 1);
                  return days.length ? (
                    <div key={m} className="rounded border border-line p-1.5">
                      <div className="mb-1 text-mute">{m}</div>
                      <div className="flex flex-wrap gap-1">{days.map((d) => <span key={d.key} className={`rounded px-1 text-[10px] ${d.profit >= 0 ? 'bg-up/15 text-up' : 'bg-down/15 text-down'}`} data-tip={`${d.key}: ${formatMoney(d.profit)}`}>{d.day}: {formatPercent(d.percent)}</span>)}</div>
                    </div>
                  ) : null;
                })}
              </div>
            )}
          </div>
        ))}
      </Card>

      <Monte a={a} />
      <p className="text-[11px] text-mute">Profit is price move × size in each market’s quote currency, before costs. Percentages are of the account balance just before each trade.</p>
    </div>
  );
}
