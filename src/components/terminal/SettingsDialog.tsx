'use client';

import { useState, type ReactNode } from 'react';
import { chartColors, DEFAULT_CANDLES, type CandleStyle, type CanvasStyle } from '@/chart/appearance';
import { TIMEZONES } from '@/chart/format';
import { useRuntime } from '@/store/runtime';
import { DEFAULT_SETTINGS, useWorkspace, type ChartSettings } from '@/store/workspace';
import { ColorField } from '@/components/ui/ColorPicker';
import { Dialog } from '@/components/ui/Dialog';

const TABS = { symbol: 'Symbol', scales: 'Scales and lines', canvas: 'Canvas' } as const;
type Tab = keyof typeof TABS;
type Flag = 'watermark' | 'sessionBreaks' | 'countdown' | 'bidAsk' | 'bidAskBox' | 'grid';

const CANDLE_ROWS = [
  { part: 'body', label: 'Body', up: 'bodyUp', down: 'bodyDown' },
  { part: 'border', label: 'Borders', up: 'borderUp', down: 'borderDown' },
  { part: 'wick', label: 'Wick', up: 'wickUp', down: 'wickDown' },
] as const;

const Line = ({ children }: { children: ReactNode }) => (
  <div className="flex min-h-9 flex-wrap items-center gap-2">{children}</div>
);

export function SettingsDialog() {
  const [tab, setTab] = useState<Tab>('symbol');
  const settings = useWorkspace((s) => s.chart.settings);
  const theme = useWorkspace((s) => s.chartTheme);
  const multiple = useWorkspace((s) => s.multi.grid !== '1');
  const animations = useWorkspace((s) => s.animations);
  const { setSettings: set, setChartTheme, applySettingsToAll } = useWorkspace.getState();
  const close = () => useRuntime.getState().open(null);

  const candles = settings.candles ?? DEFAULT_CANDLES;
  const canvas = settings.canvas ?? {};
  const colors = chartColors(theme, canvas, candles);
  const candle = (patch: Partial<CandleStyle>) => set({ candles: { ...candles, ...patch } });
  const surface = (patch: Partial<CanvasStyle>) => set({ canvas: { ...canvas, ...patch } });

  const check = (key: Flag, label: string) => (
    <label className="flex min-h-9 items-center gap-2.5">
      <input type="checkbox" className="size-4 accent-(--accent)" checked={settings[key]} onChange={(e) => set({ [key]: e.target.checked })} />
      {label}
    </label>
  );

  return (
    <Dialog title="Chart settings" onClose={close} width="max-w-md">
      <div role="tablist" className="sticky top-0 z-10 flex gap-1 border-b border-line bg-raised px-3">
        {(Object.keys(TABS) as Tab[]).map((id) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={`touch-target border-b-2 px-3 py-2 ${tab === id ? 'border-accent text-accent' : 'border-transparent text-mute'}`}>
            {TABS[id]}
          </button>
        ))}
      </div>

      <div key={tab} className="anim-fade flex min-h-72 flex-col gap-1 p-4">
        {tab === 'symbol' && (
          <>
            <h3 className="text-[11px] font-medium text-mute uppercase">Candles and bars</h3>
            {CANDLE_ROWS.map((row) => {
              const shown = (key: typeof row.up | typeof row.down) =>
                candles[key] ?? (key.endsWith('Up') ? colors.up : colors.down);
              return (
                <Line key={row.part}>
                  <label className="flex flex-1 items-center gap-2.5">
                    <input type="checkbox" className="size-4 accent-(--accent)" checked={candles[row.part]}
                      onChange={(e) => candle({ [row.part]: e.target.checked })} />
                    {row.label}
                  </label>
                  <ColorField label={`${row.label} up colour`} value={shown(row.up)} onChange={(v) => candle({ [row.up]: v })} />
                  <ColorField label={`${row.label} down colour`} value={shown(row.down)} onChange={(v) => candle({ [row.down]: v })} />
                </Line>
              );
            })}
            <Line>
              <span className="flex-1">Line and area colour</span>
              <ColorField label="Line and area colour" value={candles.line ?? colors.accent} onChange={(line) => candle({ line })} />
            </Line>
            <label className="mt-2 flex items-center justify-between gap-4">
              <span>Box size<span className="block text-[11px] text-mute">Renko, range, Kagi, point &amp; figure. 0 is automatic.</span></span>
              <input type="number" min={0} step="any" className="field !w-32" value={settings.boxSize}
                onChange={(e) => set({ boxSize: Math.max(0, Number(e.target.value) || 0) })} />
            </label>
          </>
        )}

        {tab === 'scales' && (
          <>
            <label className="flex min-h-9 items-center justify-between gap-4">Price scale
              <select className="field !w-44" value={settings.scale} onChange={(e) => set({ scale: e.target.value as ChartSettings['scale'] })}>
                <option value="normal">Linear</option><option value="log">Logarithmic</option><option value="percent">Percentage</option>
              </select>
            </label>
            <label className="flex min-h-9 items-center justify-between gap-4">Time zone
              <select className="field !w-44" value={settings.timezone} onChange={(e) => set({ timezone: e.target.value })}>
                {TIMEZONES.map((z) => <option key={z.id} value={z.id}>{z.label}</option>)}
              </select>
            </label>
            {check('countdown', 'Countdown to bar close')}
            {check('bidAsk', 'Bid and ask lines (live feeds that provide them)')}
            {check('bidAskBox', 'Bid and ask prices in the chart header')}
            {check('sessionBreaks', 'Trading day separators (intraday)')}
          </>
        )}

        {tab === 'canvas' && (
          <>
            <label className="flex min-h-9 items-center justify-between gap-4">Chart theme
              <select className="field !w-32" value={theme} onChange={(e) => setChartTheme(e.target.value as 'dark' | 'light')}>
                <option value="dark">Dark</option><option value="light">Light</option>
              </select>
            </label>
            <Line>
              <span className="flex-1">Background</span>
              <ColorField label="Background colour" value={colors.background} onChange={(background) => surface({ background })} />
            </Line>
            <Line>
              <span className="flex-1">{check('grid', 'Grid lines')}</span>
              <ColorField label="Grid colour" value={colors.grid} onChange={(grid) => surface({ grid })} />
            </Line>
            <Line>
              <span className="flex-1">Scale text</span>
              <ColorField label="Scale text colour" value={colors.text} onChange={(text) => surface({ text })} />
            </Line>
            <Line>
              <span className="flex-1">Crosshair</span>
              <ColorField label="Crosshair colour" value={canvas.crosshair ?? colors.muted} onChange={(crosshair) => surface({ crosshair })} />
            </Line>
            {check('watermark', 'Symbol watermark')}
            <label className="flex min-h-9 items-center gap-2.5 border-t border-line pt-2">
              <input type="checkbox" className="size-4 accent-(--accent)" checked={animations}
                onChange={(e) => useWorkspace.setState({ animations: e.target.checked })} />
              <span>Animations and momentum scrolling
                <span className="block text-[11px] text-mute">Applies to every chart. A device set to reduce motion has them off.</span>
              </span>
            </label>
          </>
        )}
      </div>

      <footer className="flex flex-wrap items-center gap-2 border-t border-line p-3">
        <button type="button" className="btn" onClick={() => set({ ...DEFAULT_SETTINGS, candles: undefined, canvas: undefined })}>
          Reset to defaults
        </button>
        {multiple && <button type="button" className="btn" onClick={applySettingsToAll}>Apply to all charts</button>}
        <span className="flex-1" />
        <button type="button" className="btn btn-primary" onClick={close}>Done</button>
      </footer>
    </Dialog>
  );
}
