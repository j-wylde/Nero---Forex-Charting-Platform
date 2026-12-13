'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import {
  CALENDAR_CURRENCIES, CALENDAR_SOURCE, currenciesFor, IMPACT_LABELS, IMPACTS, type CalendarEvent, type Impact,
} from '@/lib/calendar/feed';
import { fetchCalendar, fetchCalendarDay, importCalendarDay } from '@/lib/feed/api';
import { useReplay } from '@/store/replay';
import { useMarket } from '@/store/markets';
import { safeStorage } from '@/store/storage';
import { useWorkspace } from '@/store/workspace';

const KEY = 'forexcharts.calendar';

/** Gray, yellow and red for rising impact; holidays are outlined. */
const MARKS: Record<Impact, string> = {
  high: 'bg-[#e5333f]',
  medium: 'bg-[#f2c200]',
  low: 'bg-[#9aa0aa]',
  holiday: 'border border-[#9aa0aa]',
};

export function ImpactMark({ impact }: { impact: Impact }) {
  return <span role="img" aria-label={IMPACT_LABELS[impact]} title={IMPACT_LABELS[impact]}
    className={`inline-block h-2.5 w-3.5 shrink-0 rounded-[2px] ${MARKS[impact]}`} />;
}

interface Filters {
  impacts: Impact[];
  currencies: string[];
  /** Follow the currencies of the market on the chart. */
  chartOnly: boolean;
}

const DEFAULTS: Filters = { impacts: IMPACTS, currencies: CALENDAR_CURRENCIES, chartOnly: false };

function savedFilters(): Filters {
  try {
    const saved = JSON.parse(safeStorage.getItem(KEY) as string) as Partial<Filters>;
    return {
      impacts: IMPACTS.filter((i) => saved.impacts?.includes(i) ?? true),
      currencies: CALENDAR_CURRENCIES.filter((c) => saved.currencies?.includes(c) ?? true),
      chartOnly: saved.chartOnly === true,
    };
  } catch {
    return DEFAULTS;
  }
}

/** The current time, refreshed so that past events fade without a reload. */
function useNow(ms: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}

export function CalendarPanel() {
  const [filters, setFilters] = useState(savedFilters);
  const timezone = useWorkspace((s) => s.chart.settings.timezone);
  const market = useMarket(useWorkspace((s) => s.chart.symbol));
  // While replaying, the calendar follows the replay clock instead of the real one.
  const replaying = useReplay((s) => s.status === 'on');
  const replayNow = useReplay((s) => s.now) * 1000;
  const realNow = useNow(30_000);
  const now = replaying ? replayNow : realNow;
  const [importing, setImporting] = useState<{ busy: boolean; error: string }>({ busy: false, error: '' });
  // One fetch per replay day; the clock only filters what has happened by then.
  const replayDay = new Date(replayNow).toISOString().slice(0, 10);
  const query = useQuery({
    queryKey: replaying ? ['calendar', 'replay', replayDay] : ['calendar'],
    queryFn: ({ signal }) => (replaying ? fetchCalendarDay(replayDay, signal) : fetchCalendar(signal)),
    staleTime: replaying ? 60 * 60_000 : 10 * 60_000,
    refetchInterval: replaying ? false : 10 * 60_000,
    retry: false,
  });
  const list = useRef<HTMLDivElement>(null);

  const change = (patch: Partial<Filters>) => {
    const next = { ...filters, ...patch };
    setFilters(next);
    safeStorage.setItem(KEY, JSON.stringify(next));
  };
  const toggle = <T,>(values: T[], value: T) =>
    values.includes(value) ? values.filter((v) => v !== value) : [...values, value];

  const own = currenciesFor(market);
  const wanted = filters.chartOnly ? own : filters.currencies;
  const everyCurrency = !filters.chartOnly && filters.currencies.length === CALENDAR_CURRENCIES.length;
  const zone = timezone === 'local' ? undefined : timezone;
  const day = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: zone });
  const replayLabel = day.format(replayNow);
  // In replay only what has already happened on the replay day is shown, newest first. Nothing later leaks in.
  const shown = (query.data?.events ?? []).filter((e) => !replaying || (e.time <= replayNow && day.format(e.time) === replayLabel));
  const events = shown
    .filter((e) => filters.impacts.includes(e.impact) && (everyCurrency || e.currency === 'All' || wanted.includes(e.currency)))
    .sort((a, b) => (replaying ? b.time - a.time : a.time - b.time));

  const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: zone });
  const days: Array<{ label: string; events: CalendarEvent[] }> = [];
  for (const event of events) {
    const label = day.format(event.time);
    if (days[days.length - 1]?.label !== label) days.push({ label, events: [] });
    days[days.length - 1].events.push(event);
  }
  const next = replaying ? undefined : events.find((e) => e.time >= now)?.id;

  // Opens at the next event rather than at the start of the week.
  const loaded = Boolean(query.data);
  useEffect(() => {
    const box = list.current;
    const row = box?.querySelector<HTMLElement>('[data-next]');
    // Leaves room for the sticky day heading.
    if (box && row) box.scrollTop = Math.max(0, row.offsetTop - 30);
  }, [loaded]);

  const chip = (selected: boolean) =>
    `touch-target rounded border px-1.5 py-0.5 text-[11px] ${selected ? 'border-accent bg-accent-soft text-accent' : 'border-line text-mute'}`;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-1.5 border-b border-line p-2">
        <div role="group" aria-label="Impact filter" className="flex flex-wrap gap-1">
          {IMPACTS.map((impact) => (
            <button key={impact} type="button" aria-pressed={filters.impacts.includes(impact)}
              className={`${chip(filters.impacts.includes(impact))} inline-flex items-center gap-1`}
              onClick={() => change({ impacts: toggle(filters.impacts, impact) })}>
              <ImpactMark impact={impact} /> {impact === 'holiday' ? 'Holiday' : impact[0].toUpperCase() + impact.slice(1)}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-[11px]">
          <input type="checkbox" className="accent-(--accent)" checked={filters.chartOnly}
            onChange={(e) => change({ chartOnly: e.target.checked })} />
          Only {own.length ? own.join(' and ') : 'currencies'} for {market.ticker}
        </label>
        {!filters.chartOnly && (
          <div role="group" aria-label="Currency filter" className="flex flex-wrap gap-1">
            {CALENDAR_CURRENCIES.map((c) => (
              <button key={c} type="button" aria-pressed={filters.currencies.includes(c)} className={chip(filters.currencies.includes(c))}
                onClick={() => change({ currencies: toggle(filters.currencies, c) })}>
                {c}
              </button>
            ))}
            <button type="button" className="px-1 text-[11px] text-accent"
              onClick={() => change({ currencies: everyCurrency ? [] : CALENDAR_CURRENCIES })}>
              {everyCurrency ? 'Clear' : 'All'}
            </button>
          </div>
        )}
      </div>

      <div ref={list} className="relative min-h-0 flex-1 overflow-y-auto">
        {replaying && <p className="border-b border-line bg-raised px-3 py-1 text-[11px]">Replay: events up to {new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: zone }).format(replayNow)}. Later events stay hidden.</p>}
        {query.isPending && <p className="p-3 text-mute">{replaying ? 'Loading saved events…' : 'Loading this week’s events…'}</p>}
        {query.isError && (
          <div role="alert" className="space-y-2 p-3">
            <p>{query.error.message}.</p>
            <button type="button" className="btn" disabled={query.isFetching} onClick={() => void query.refetch()}>Try again</button>
          </div>
        )}
        {replaying && loaded && query.data?.covered === false && (
          <div role="status" className="space-y-2 p-3 text-mute">
            <p>No calendar data is saved for {replayDay}. The weekly feed only covers the current week.</p>
            <button type="button" className="btn btn-primary" disabled={importing.busy}
              onClick={() => {
                setImporting({ busy: true, error: '' });
                importCalendarDay(replayDay)
                  .then(() => { setImporting({ busy: false, error: '' }); return query.refetch(); })
                  .catch((e: Error) => setImporting({ busy: false, error: e.message }));
              }}>
              {importing.busy ? 'Loading…' : `Load ${replayDay} from Forex Factory`}
            </button>
            {importing.error && <p role="alert" className="text-down">{importing.error}</p>}
            <p className="text-[11px]">Reads that one day from forexfactory.com once, for your own use, and saves it on this server.</p>
          </div>
        )}
        {loaded && !events.length && (!replaying || query.data?.covered !== false) && (
          <p className="p-3 text-mute">{replaying && !shown.length ? 'No events yet on this day at the replay time.' : 'No events match these filters.'}</p>
        )}
        {days.map((d) => (
          <section key={d.label} aria-label={d.label}>
            <h3 className="sticky top-0 z-10 border-b border-line bg-raised px-3 py-1 text-[11px] font-semibold">{d.label}</h3>
            <ul>
              {d.events.map((e) => (
                <li key={e.id} data-next={e.id === next || undefined} data-impact={e.impact}
                  className={`grid grid-cols-[2.6rem_2.2rem_1rem_1fr] items-start gap-x-1.5 border-b border-line/60 px-3 py-1.5 ${
                    !replaying && e.time < now ? 'opacity-55' : ''} ${e.id === next ? 'bg-accent-soft' : ''}`}>
                  <time dateTime={new Date(e.time).toISOString()}>{clock.format(e.time)}</time>
                  <span className="font-semibold">{e.currency}</span>
                  <span className="pt-1"><ImpactMark impact={e.impact} /></span>
                  <span className="min-w-0">
                    <span className="block break-words">{e.title}</span>
                    {(e.forecast || e.previous || e.actual) && (
                      <span className="block text-[11px] text-mute">
                        {e.actual && <><b className="font-semibold text-ink">Actual {e.actual}</b> · </>}Forecast {e.forecast || '—'} · Previous {e.previous || '—'}
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <footer className="border-t border-line px-3 py-1.5 text-[11px] text-mute">
        {query.data?.stale && <p className="text-down">The feed could not be refreshed. Showing the last events read.</p>}
        <p>
          {replaying ? 'Saved weeks' : 'This week'}, from <a className="underline" href={CALENDAR_SOURCE.url} target="_blank" rel="noreferrer">{CALENDAR_SOURCE.name}</a>.
          The feed has no actual results.
        </p>
      </footer>
    </div>
  );
}
