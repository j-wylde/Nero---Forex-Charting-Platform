'use client';

import {
  BellPlus, CandlestickChart, ChevronDown, FunctionSquare, Maximize2, Moon, PanelBottom, PanelRight,
  Radar, Redo2, Rewind, Search, SquareCode, Settings, Star, Sun, Undo2,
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
import { AccountMenu } from './AccountMenu';
import { openBottomTab } from './BottomPanel';
import { ExportMenu } from './ExportMenu';
import { LayoutMenu } from './LayoutMenu';

const Divider = () => <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-line" />;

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
      <div className="hidden items-center md:flex">
        {sorted.map((tf) => (
          <IconButton key={tf} label={`Timeframe ${timeframeLabel(tf)}`} active={tf === current} onClick={() => setTimeframe(tf)}>
            {timeframeLabel(tf)}
          </IconButton>
        ))}
      </div>
      <Menu width={250}
        trigger={(open, toggle) => (
          <IconButton label="All timeframes" active={open} onClick={toggle}>
            <span className="md:hidden">{timeframeLabel(current)}</span><ChevronDown size={14} />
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
                      <Star size={13} className={favorites.includes(tf) ? 'fill-accent text-accent' : 'text-mute'} />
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
  const canUndo = useWorkspace((s) => s.past.length > 0);
  const canRedo = useWorkspace((s) => s.future.length > 0);
  const { setChartType, undo, redo, setTheme, setPanels } = useWorkspace.getState();
  const open = useRuntime.getState().open;
  const replaying = useReplay((s) => s.status !== 'off');

  return (
    <header className="flex h-11 shrink-0 items-center gap-0.5 overflow-x-auto bg-panel px-1.5">
      <span className="mr-1 flex shrink-0 items-center gap-1.5 pl-0.5 font-semibold">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icon.svg" alt="" width={22} height={22} />
        <span className="hidden xl:inline">ForexCharts</span>
      </span>
      <button type="button" onClick={() => open('search')} aria-label="Search symbols" title="Search symbols (Ctrl+K)"
        className="touch-target flex h-8 shrink-0 items-center gap-2 rounded px-2 font-semibold hover:bg-hover">
        <Search size={15} className="text-mute" /> {tickerOf(symbol)}
      </button>
      <Divider />
      <Timeframes />
      <Divider />
      <Menu
        trigger={(isOpen, toggle) => (
          <IconButton label="Chart type" active={isOpen} onClick={toggle}><CandlestickChart size={18} /></IconButton>
        )}>
        {(close) => CHART_TYPES.map((t) => (
          <MenuItem key={t.id} active={t.id === chartType} onClick={() => { setChartType(t.id); close(); }}>{t.label}</MenuItem>
        ))}
      </Menu>
      <IconButton label="Indicators" onClick={() => open('indicators')}>
        <FunctionSquare size={17} /><span className="hidden lg:inline">Indicators</span>
      </IconButton>
      <IconButton label="Create alert" onClick={() => useRuntime.setState({ alertDraft: draftAlert() })}>
        <BellPlus size={17} /><span className="hidden lg:inline">Alert</span>
      </IconButton>
      <IconButton label="Bar replay" active={replaying}
        onClick={() => (replaying ? useReplay.getState().exit() : useReplay.getState().pick())}>
        <Rewind size={17} /><span className="hidden lg:inline">Replay</span>
      </IconButton>
      <IconButton label="Market screener" onClick={() => open('screener')}>
        <Radar size={17} /><span className="hidden 2xl:inline">Screener</span>
      </IconButton>
      <IconButton label="Script editor" onClick={() => openBottomTab('editor')}>
        <SquareCode size={17} /><span className="hidden 2xl:inline">Scripts</span>
      </IconButton>
      <Divider />
      <IconButton label="Undo (Ctrl+Z)" disabled={!canUndo} onClick={undo}><Undo2 size={17} /></IconButton>
      <IconButton label="Redo (Ctrl+Y)" disabled={!canRedo} onClick={redo}><Redo2 size={17} /></IconButton>
      <span className="min-w-2 flex-1" />
      <LayoutMenu />
      <ExportMenu />
      <IconButton label="Chart settings" onClick={() => open('settings')}><Settings size={17} /></IconButton>
      <IconButton label={theme === 'dark' ? 'Light theme' : 'Dark theme'} onClick={() => {
        const next = theme === 'dark' ? 'light' : 'dark';
        setTheme(next);
        if (useWorkspace.getState().chartTheme !== next) useRuntime.setState({ themePrompt: true });
      }}>
        {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
      </IconButton>
      <IconButton label="Bottom panel" active={panels.bottomOpen} onClick={() => setPanels({ bottomOpen: !panels.bottomOpen })}><PanelBottom size={17} /></IconButton>
      <span className="sticky right-0 z-10 flex shrink-0 rounded bg-panel md:static">
        <IconButton label="Side panel" active={panels.rightOpen} onClick={() => setPanels({ rightOpen: !panels.rightOpen })}><PanelRight size={17} /></IconButton>
      </span>
      <IconButton label="Fullscreen" onClick={() => {
        if (document.fullscreenElement) void document.exitFullscreen();
        else void document.getElementById('terminal')?.requestFullscreen?.().catch(() => useWorkspace.getState().notify('Fullscreen is not available here.'));
      }}><Maximize2 size={16} /></IconButton>
      <AccountMenu />
    </header>
  );
}
