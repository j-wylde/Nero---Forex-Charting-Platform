'use client';

import { CalendarSearch, ChevronsRight, Maximize } from 'lucide-react';
import { useEffect, useState } from 'react';
import { TIMEZONES } from '@/chart/format';
import { RANGES } from '@/lib/market/ranges';
import { activePane, useRuntime } from '@/store/runtime';
import { useWorkspace, type ChartSettings } from '@/store/workspace';
import { IconButton } from '@/components/ui/IconButton';
import { Menu, MenuItem, MenuLabel } from '@/components/ui/Menu';

/** "UTC+1" for the zone at this moment, following daylight saving. */
function offsetLabel(zone: string | undefined, at: number): string {
  const part = new Intl.DateTimeFormat('en-GB', { timeZone: zone, timeZoneName: 'shortOffset' })
    .formatToParts(at).find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
  return part.replace('GMT', 'UTC');
}

/** The chart's clock, which also chooses its time zone. Also reports auto scaling. */
function Clock({ onTick }: { onTick: () => void }) {
  const timezone = useWorkspace((s) => s.chart.settings.timezone);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
      onTick();
    }, 1000);
    return () => clearInterval(timer);
  }, [onTick]);
  const zone = timezone === 'local' ? undefined : timezone;
  const time = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZone: zone,
  }).format(now);

  return (
    <Menu width={190}
      trigger={(open, toggle) => (
        <IconButton label="Time zone" active={open} onClick={toggle}>
          <span className="px-1 text-xs whitespace-nowrap">
            <span className="hidden sm:inline">{time} </span>({offsetLabel(zone, now)})
          </span>
        </IconButton>
      )}>
      {(close) => (
        <>
          <MenuLabel>Time zone</MenuLabel>
          {TIMEZONES.map((z) => (
            <MenuItem key={z.id} active={z.id === timezone} hint={offsetLabel(z.id === 'local' ? undefined : z.id, now)}
              onClick={() => { useWorkspace.getState().setSettings({ timezone: z.id }); close(); }}>
              {z.label}
            </MenuItem>
          ))}
        </>
      )}
    </Menu>
  );
}

function GoToDate() {
  const [date, setDate] = useState('');
  return (
    <Menu width={230}
      trigger={(open, toggle) => (
        <IconButton label="Go to date" active={open} onClick={toggle}><CalendarSearch size={16} /></IconButton>
      )}>
      {(close) => (
        <form className="space-y-2 px-3 py-2"
          onSubmit={(e) => {
            e.preventDefault();
            const time = Date.parse(`${date}T00:00:00Z`) / 1000;
            if (!Number.isFinite(time)) return;
            const { chart, multi } = useWorkspace.getState();
            useRuntime.getState().setPane(multi.active, { goal: { kind: 'date', time, timeframe: chart.timeframe } });
            close();
          }}>
          <label className="block text-[11px] text-mute">Go to date
            <input autoFocus required type="date" className="field mt-1" value={date}
              max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDate(e.target.value)} />
          </label>
          <button type="submit" className="btn btn-primary w-full">Go</button>
        </form>
      )}
    </Menu>
  );
}

/** The strip under the charts: quick ranges, go to date, clock and price scale modes. */
export function RangeBar() {
  const scale = useWorkspace((s) => s.chart.settings.scale);
  const [auto, setAuto] = useState(true);
  const [watch] = useState(() => () => setAuto(activePane().controller?.autoScale ?? true));

  const setScale = (next: ChartSettings['scale']) =>
    useWorkspace.getState().setSettings({ scale: scale === next ? 'normal' : next });
  const choose = (id: (typeof RANGES)[number]['id'], timeframe: string) => {
    const w = useWorkspace.getState();
    w.setTimeframe(timeframe);
    useRuntime.getState().setPane(w.multi.active, { goal: { kind: 'range', id, timeframe } });
  };
  const text = (value: string) => <span className="px-0.5 text-xs">{value}</span>;

  return (
    // Kept outside the canvas so nothing covers prices or the library's attribution mark.
    <div className="flex shrink-0 items-center gap-0.5 overflow-x-auto border-t border-line px-1.5">
      <div role="group" aria-label="Date range" className="flex shrink-0 items-center">
        {RANGES.map((r) => (
          <IconButton key={r.id} label={`Show ${r.label.toLowerCase()}`} onClick={() => choose(r.id, r.timeframe)}>{text(r.id)}</IconButton>
        ))}
      </div>
      <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-line" />
      <GoToDate />
      <IconButton label="Latest bars (Alt+A)" onClick={() => activePane().controller?.showRecent()}><ChevronsRight size={16} /></IconButton>
      <IconButton label="Fit all loaded data" onClick={() => activePane().controller?.fit()}><Maximize size={14} /></IconButton>
      <span className="min-w-2 flex-1" />
      <Clock onTick={watch} />
      <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-line" />
      <IconButton label="Percentage scale" active={scale === 'percent'} onClick={() => setScale('percent')}>{text('%')}</IconButton>
      <IconButton label="Logarithmic scale" active={scale === 'log'} onClick={() => setScale('log')}>{text('log')}</IconButton>
      <IconButton label="Auto price scale" active={auto}
        onClick={() => { activePane().controller?.setAutoScale(!auto); setAuto(!auto); }}>
        {text('auto')}
      </IconButton>
    </div>
  );
}
