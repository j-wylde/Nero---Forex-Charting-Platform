'use client';

import {
  AlarmClockPlus, CandlestickChart, ChevronDown, Maximize, Moon, PanelBottom, PanelRight,
  Radar, Redo2, Rewind, Search, SquareCode, SquareFunction, Settings, Star, Sun, Undo2,
} from 'lucide-react';
import { useState } from 'react';
import { draftAlert } from '@/lib/alerts/draft';
import { CHART_TYPES } from '@/lib/charttypes/transforms';
import { tickerOf } from '@/lib/market/symbols';
import { parseTimeframe, PRESET_TIMEFRAMES, timeframeLabel } from '@/lib/market/timeframes';
import { useReplay } from '@/store/replay';
import { useRuntime } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';
import { IconButton } from '@/components/ui/IconButton';
import { Menu, MenuItem, MenuLabel } from '@/components/ui/Menu';
import { useScrollFade } from '@/components/ui/useScrollFade';
import { AccountMenu } from './AccountMenu';
import { openBottomTab } from './BottomPanel';
import { ExportMenu } from './ExportMenu';
import { DockedFavoriteToolbar } from './FavoriteToolbar';
import { LayoutMenu } from './LayoutMenu';
import { useRightPanel } from './useRightPanel';

const Divider = () => <span aria-hidden className="mx-1.5 h-6 w-px shrink-0 bg-line" />;

/** Top bar icons: large, with a light stroke. */
const ICON = { size: 22, strokeWidth: 1.5 } as const;

function Timeframes() {
  const current = useWorkspace((s) => s.chart.timeframe);
  const favorites = useWorkspace((s) => s.favorites);
  const { setTimeframe, toggleFavorite } = useWorkspace.getState();
  const [custom, setCustom] = useState('');
  const [invalid, setInvalid] = useState(false);
  const shown = favorites.includes(current) ? favorites : [...favorites, current];
  const order = PRESET_TIMEFRAMES.flatMap((g) => g.ids);
  const sorted = [...shown].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));

  return (
    <div className="flex shrink-0 items-center">
      <div className="hidden items-center min-[1120px]:flex">
        {sorted.map((tf) => (
          <IconButton key={tf} label={`Timeframe ${timeframeLabel(tf)}`} active={tf === current} onClick={() => setTimeframe(tf)}>
            {timeframeLabel(tf)}
          </IconButton>
        ))}
      </div>
      <Menu width={250}
        trigger={(open, toggle) => (
          <IconButton label="All timeframes" active={open} onClick={toggle}>
            <span className="min-[1120px]:hidden">{timeframeLabel(current)}</span><ChevronDown size={17} strokeWidth={1.5} />
          </IconButton>
        )}>
        {(close) => (
          <>
            <form className="flex gap-1.5 px-3 py-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                const tf = parseTimeframe(custom);
                if (!tf) return setInvalid(true);
                setTimeframe(tf.id);
                setCustom('');
                close();
              }}>
              <input className="field" aria-label="Custom interval" aria-invalid={invalid} placeholder="Custom: 7m, 2h, 2D"
                value={custom} onChange={(e) => { setCustom(e.target.value); setInvalid(false); }} />
              <button type="submit" className="btn">Apply</button>
            </form>
            {invalid && <p role="alert" className="px-3 text-[11px] text-down">Use a number with s, m, h, D, W or M.</p>}
            {PRESET_TIMEFRAMES.map((group) => (
              <div key={group.group}>
                <MenuLabel>{group.group}</MenuLabel>
                {group.ids.map((tf) => (
                  <div key={tf} className="flex items-center">
                    <MenuItem active={tf === current} onClick={() => { setTimeframe(tf); close(); }}>{timeframeLabel(tf)}</MenuItem>
                    <IconButton label={`${favorites.includes(tf) ? 'Unpin' : 'Pin'} ${timeframeLabel(tf)} in toolbar`} onClick={() => toggleFavorite(tf)}>
                      <Star size={16} className={favorites.includes(tf) ? 'fill-accent text-accent' : 'text-mute'} />
                    </IconButton>
                  </div>
                ))}
              </div>
            ))}
            <p className="px-3 py-2 text-[11px] text-mute">Second intervals are available for Binance crypto only. Deriv and Capital.com start at 1 minute.</p>
          </>
        )}
      </Menu>
    </div>
  );
}

export function TopBar() {
  const symbol = useWorkspace((s) => s.chart.symbol);
  const chartType = useWorkspace((s) => s.chart.chartType);
  const theme = useWorkspace((s) => s.theme);
  const panels = useWorkspace((s) => s.panels);
  const side = useRightPanel();
  const canUndo = useWorkspace((s) => s.past.length > 0);
  const canRedo = useWorkspace((s) => s.future.length > 0);
  const { setChartType, undo, redo, setTheme, setPanels } = useWorkspace.getState();
  const open = useRuntime.getState().open;
  const replaying = useReplay((s) => s.status !== 'off');
  const bar = useScrollFade<HTMLElement>();

  return (
    // The descendant rules give every button here the same, roomier size; menus open outside it.
    <header ref={bar} id="topbar" className="scroll-fade data-[drop]:bg-accent/15 data-[drop]:shadow-[inset_0_0_0_2px_var(--color-accent)] flex h-[52px] shrink-0 items-center gap-0.5 overflow-x-auto bg-panel px-2 text-sm max-lg:[--fade-pin:44px] [@media(max-height:500px)]:h-11 [&_button]:!h-9 [&_button]:!min-w-9 [&_button]:!rounded-md">
      <span className="mr-1.5 flex shrink-0 items-center gap-2 text-[15px] font-semibold">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icon.svg" alt="" width={28} height={28} />
        <span className="hidden 2xl:inline">ChartingPips</span>
      </span>
      <button type="button" onClick={() => open('search')} aria-label="Search symbols" title="Search symbols (Ctrl+K)"
        className="touch-target flex shrink-0 items-center gap-2 !rounded-full bg-hover pr-4 pl-3 font-bold hover:brightness-110">
        <Search size={18} strokeWidth={1.75} className="text-mute" /> {tickerOf(symbol)}
      </button>
      <Divider />
      <Timeframes />
      <Divider />
      <Menu
        trigger={(isOpen, toggle) => (
          <IconButton label="Chart type" active={isOpen} onClick={toggle}><CandlestickChart {...ICON} /></IconButton>
        )}>
        {(close) => CHART_TYPES.map((t) => (
          <MenuItem key={t.id} active={t.id === chartType} onClick={() => { setChartType(t.id); close(); }}>{t.label}</MenuItem>
        ))}
      </Menu>
      <IconButton label="Indicators" onClick={() => open('indicators')}>
        <SquareFunction {...ICON} /><span className="hidden xl:inline">Indicators</span>
      </IconButton>
      <IconButton label="Create alert" onClick={() => useRuntime.setState({ alertDraft: draftAlert() })}>
        <AlarmClockPlus {...ICON} /><span className="hidden xl:inline">Alert</span>
      </IconButton>
      <IconButton label="Bar replay" active={replaying}
        onClick={() => (replaying ? useReplay.getState().exit() : useReplay.getState().pick())}>
        <Rewind {...ICON} /><span className="hidden xl:inline">Replay</span>
      </IconButton>
      <IconButton label="Market screener" onClick={() => open('screener')}>
        <Radar {...ICON} /><span className="hidden 2xl:inline">Screener</span>
      </IconButton>
      <IconButton label="Script editor" onClick={() => openBottomTab('editor')}>
        <SquareCode {...ICON} /><span className="hidden 2xl:inline">Scripts</span>
      </IconButton>
      <Divider />
      <IconButton label="Undo (Ctrl+Z)" disabled={!canUndo} onClick={undo}><Undo2 {...ICON} /></IconButton>
      <IconButton label="Redo (Ctrl+Y)" disabled={!canRedo} onClick={redo}><Redo2 {...ICON} /></IconButton>
      <span className="min-w-2 flex-1" />
      <DockedFavoriteToolbar />
      <LayoutMenu />
      <ExportMenu />
      <IconButton label="Chart settings" onClick={() => open('settings')}><Settings {...ICON} /></IconButton>
      <IconButton label={theme === 'dark' ? 'Light theme' : 'Dark theme'} onClick={() => {
        const next = theme === 'dark' ? 'light' : 'dark';
        setTheme(next);
        if (useWorkspace.getState().chartTheme !== next) useRuntime.setState({ themePrompt: true });
      }}>
        {theme === 'dark' ? <Sun {...ICON} /> : <Moon {...ICON} />}
      </IconButton>
      <IconButton label="Bottom panel" active={panels.bottomOpen} onClick={() => setPanels({ bottomOpen: !panels.bottomOpen })}><PanelBottom {...ICON} /></IconButton>
      <span className="sticky right-0 z-10 flex shrink-0 rounded bg-panel lg:static">
        <IconButton label="Side panel" active={side.open} onClick={() => (side.open ? side.close() : side.show())}><PanelRight {...ICON} /></IconButton>
      </span>
      <IconButton label="Fullscreen" onClick={() => {
        if (document.fullscreenElement) void document.exitFullscreen();
        else void document.getElementById('terminal')?.requestFullscreen?.().catch(() => useWorkspace.getState().notify('Fullscreen is not available here.'));
      }}><Maximize {...ICON} /></IconButton>
      <AccountMenu />
    </header>
  );
}
