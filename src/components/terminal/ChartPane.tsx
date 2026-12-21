'use client';

import { formatTime } from '@/chart/format';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Eye } from 'lucide-react';
import { chartTone } from '@/chart/appearance';
import { ChartController, type ChartConfig } from '@/chart/ChartController';
import { ChartFeed } from '@/lib/feed/ChartFeed';
import { pipSize } from '@/lib/market/pips';
import { rangeStart } from '@/lib/market/ranges';
import { nextBarTime, requireTimeframe, timeframeLabel, timeframeSeconds } from '@/lib/market/timeframes';
import type { Candle } from '@/lib/market/types';
import { ReplaySession } from '@/lib/replay/session';
import { ChartScripts } from '@/lib/script/chartRunner';
import { priceAlertMarks } from '@/lib/alerts/model';
import { EMPTY_LEGEND, useRuntime } from '@/store/runtime';
import { useMarket } from '@/store/markets';
import { useReplay } from '@/store/replay';
import { paneDocument, useWorkspace } from '@/store/workspace';
import { AlertOverlay } from './AlertOverlay';
import { DrawingEditor } from './DrawingEditor';
import { DrawingTemplatesMenu } from './DrawingTemplatesMenu';
import { LatestButton } from './LatestButton';
import { DRAWING_META } from '@/lib/drawings/model';
import { Legend } from './Legend';
import { PriceAxisAdd } from './PriceAxisAdd';
import { StatusOverlay } from './StatusBadge';

const NO_DRAWINGS: never[] = [];

/** One chart of the grid: its renderer, data source and scripts. */
export function ChartPane({ index }: { index: number }) {
  const area = useRef<HTMLElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const controller = useRef<ChartController | null>(null);
  const feed = useRef<ChartFeed | null>(null);
  const scripts = useRef<ChartScripts | null>(null);

  const chart = useWorkspace((s) => paneDocument(s, index));
  const active = useWorkspace((s) => s.multi.active === index);
  const multiple = useWorkspace((s) => s.multi.grid !== '1');
  const theme = useWorkspace((s) => s.chartTheme);
  const drawings = useWorkspace((s) => s.drawings[paneDocument(s, index).symbol] ?? NO_DRAWINGS);
  const selected = useWorkspace((s) => (s.multi.active === index ? s.selectedDrawing : null));
  const alsoRaw = useWorkspace((s) => s.alsoSelected);
  const also = useMemo(() => (selected ? alsoRaw : []), [selected, alsoRaw]);
  const tool = useWorkspace((s) => s.tool);
  const magnet = useWorkspace((s) => s.magnet);
  const cursor = useWorkspace((s) => s.cursor);
  const toolStyles = useWorkspace((s) => s.toolStyles);
  const library = useWorkspace((s) => s.scripts);
  const hidden = useRuntime((s) => s.hideDrawings);
  const stay = useWorkspace((s) => s.stayInDrawing);
  const locked = useWorkspace((s) => s.lockDrawings);
  const animations = useWorkspace((s) => s.animations);
  const zooming = useRuntime((s) => s.zooming);
  const replaying = useReplay((s) => s.status === 'on');
  const picking = useReplay((s) => s.status === 'picking');
  const alerts = useWorkspace((s) => s.alerts);

  const { symbol, timeframe, chartType, settings } = chart;
  // Double-tapping the chart sets every indicator aside, so the price chart has the whole pane.
  // It is a view setting of this pane only: nothing saved changes, and a second double-tap brings them back.
  const [focused, setFocused] = useState(false);
  const indicators = useMemo(
    () => (focused ? chart.indicators.map((i) => (i.hidden ? i : { ...i, hidden: true })) : chart.indicators),
    [chart.indicators, focused],
  );
  const hasStudies = chart.indicators.length + chart.scripts.length > 0;
  const lastTap = useRef({ at: 0, x: 0, y: 0 });
  const studyCount = chart.indicators.length + chart.scripts.length;
  // Adding a study means the person wants to see it.
  const studies = useRef(studyCount);
  useEffect(() => {
    if (studyCount > studies.current) setFocused(false);
    studies.current = studyCount;
  }, [studyCount]);
  const { canvas } = settings;
  const tone = chartTone(theme, canvas);
  const market = useMarket(symbol);
  const current = useRef({ symbol, timeframe });
  current.current = { symbol, timeframe };

  const config = useMemo<ChartConfig>(
    () => ({
      ...settings,
      chartType,
      timeframe,
      theme,
      cursor,
      animations,
      symbolLabel: `${market.ticker} · ${timeframeLabel(timeframe)}`,
      precision: market.precision,
      pip: pipSize(market),
      forexDay: market.category !== 'crypto' && market.category !== 'synthetics',
    }),
    [settings, chartType, timeframe, theme, cursor, animations, symbol, market],
  );

  // The controller lives for the whole component; later effects feed it.
  const initial = useRef(config);
  useEffect(() => {
    const instance = new ChartController(host.current!, initial.current, {
      onLegend: (legend) => useRuntime.getState().setPane(index, { legend }),
      // Live charts page through their feed; during replay the session does.
      onNeedHistory: () => {
        void feed.current?.loadOlder();
        void useRuntime.getState().panes[index]?.replay?.loadOlder();
      },
      onDrawings: (list) => useWorkspace.getState().commitDrawings(list, current.current.symbol),
      onSelect: (id) => useWorkspace.getState().select(id),
      onSelectMany: (ids) => useWorkspace.getState().selectMany(ids),
      onToolDone: () => useWorkspace.setState({ tool: null }),
      onContextMenu: (request) => useRuntime.setState({ chartMenu: { ...request, pane: index } }),
      onZoomDone: () => useRuntime.setState({ zooming: false }),
      onMoveAlert: (id, price) => useWorkspace.getState().moveAlert(id, price),
      onEditAlert: (id) => useRuntime.setState({ alertDraft: useWorkspace.getState().alerts.find((a) => a.id === id) ?? null }),
      onEditDrawing: (id) => {
        const drawing = useWorkspace.getState().drawings[current.current.symbol]?.find((d) => d.id === id);
        useRuntime.setState({ editingDrawing: id, drawingTab: drawing?.type === 'text' ? 'text' : 'style' });
      },
      onCrosshair: (time) => {
        if (!useWorkspace.getState().multi.sync.crosshair) return;
        useRuntime.getState().panes.forEach((pane, i) => i !== index && pane?.controller?.showCrosshair(time));
      },
      onClickBar: (time) => {
        const replay = useReplay.getState();
        if (replay.status === 'picking') replay.start(nextBarTime(time, requireTimeframe(current.current.timeframe)));
      },
    });
    controller.current = instance;
    const runner = new ChartScripts((renders, scriptErrors) => {
      instance.setScripts(renders);
      useRuntime.getState().setPane(index, { scriptErrors });
    });
    scripts.current = runner;
    useRuntime.getState().setPane(index, { controller: instance });
    return () => {
      runner.dispose();
      instance.destroy();
      controller.current = null;
      useRuntime.getState().setPane(index, { controller: null, replay: null });
    };
  }, [index]);

  // Moves to a requested range or date, loading older bars until it is covered.
  const goal = useRuntime((s) => s.panes[index]?.goal);
  const dataKey = useRuntime((s) => s.panes[index]?.dataKey);
  const info = useRuntime((s) => s.panes[index]?.feed);
  useEffect(() => {
    const view = controller.current;
    if (!goal || !view || goal.timeframe !== timeframe || dataKey !== `${symbol}|${timeframe}`) return;
    // The first page is shown before the feed says whether there is more.
    if (!replaying && info?.hasMore === undefined) return;
    const target = goal.kind === 'date'
      ? { from: goal.time, covered: (view.bars[0]?.time ?? Infinity) <= goal.time }
      : rangeStart(goal.id, view.bars, config.forexDay);
    if (!target.covered && !replaying && info?.hasMore) {
      if (!info.loadingOlder) void feed.current?.loadOlder();
      return;
    }
    if (goal.kind === 'date') view.showAt(goal.time);
    else view.showRange(target.from);
    useRuntime.getState().setPane(index, { goal: null });
  }, [goal, dataKey, info, symbol, timeframe, replaying, config.forexDay, index]);

  // Changing the timeframe while scrolled back keeps the same place on the chart instead of jumping to the
  // latest bars: the middle of the view is remembered here, before the new data replaces the old, and the
  // goal above loads older bars if the new timeframe needs them and then centres on that time.
  const left = useRef({ symbol, timeframe });
  useEffect(() => {
    const was = left.current;
    left.current = { symbol, timeframe };
    if (was.symbol !== symbol || was.timeframe === timeframe) return;
    // A range or date asked for together with the change is the one to go to.
    if (useRuntime.getState().panes[index]?.goal?.timeframe === timeframe) return;
    const time = controller.current?.viewTime();
    useRuntime.getState().setPane(index, { goal: time == null ? null : { kind: 'date', time, timeframe } });
  }, [symbol, timeframe, index]);

  useEffect(() => controller.current?.setConfig(config), [config]);
  useEffect(() => controller.current?.setIndicators(indicators), [indicators]);
  useEffect(() => {
    controller.current?.alerts.set(replaying ? [] : priceAlertMarks(alerts, symbol, Date.now()));
  }, [alerts, symbol, replaying]);
  useEffect(() => {
    controller.current?.setDrawingState({
      drawings, selected, also, tool, magnet, styles: toolStyles, stay, locked, zooming, hideAll: hidden,
    });
  }, [drawings, selected, also, tool, magnet, toolStyles, hidden, stay, locked, zooming]);
  // Picking a drawing tool puts the zoom tool away, and shows hidden drawings
  // so the new one can be seen.
  useEffect(() => {
    if (tool) useRuntime.setState({ zooming: false, hideDrawings: false });
  }, [tool]);

  useEffect(() => {
    const items = chart.scripts.flatMap((instance) => {
      const script = library.find((s) => s.id === instance.scriptId);
      return script && !instance.hidden && !focused ? [{ uid: instance.uid, source: script.source, inputs: instance.inputs }] : [];
    });
    scripts.current?.configure(items, {
      symbol, timeframe, precision: market.precision, forexDay: market.category !== 'crypto' && market.category !== 'synthetics',
    });
  }, [chart.scripts, library, symbol, timeframe, market, focused]);

  useEffect(() => {
    const view = controller.current!;
    const { setPane } = useRuntime.getState();
    view.reset([]);
    view.setQuote(null, null);
    view.setLive(false);
    scripts.current?.update([]);
    setPane(index, { legend: EMPTY_LEGEND, quote: { bid: null, ask: null }, feed: { status: 'connecting' }, dataKey: null });

    const show = {
      onReset: (candles: Candle[]) => {
        view.reset(candles);
        scripts.current?.update(candles);
        setPane(index, { dataKey: `${symbol}|${timeframe}` });
      },
      onMerge: (candles: Candle[]) => {
        view.merge(candles);
        scripts.current?.update(candles);
      },
      onUpdate: (candle: Candle, candles: Candle[]) => {
        view.update(candle, candles);
        scripts.current?.update(candles);
      },
    };

    if (replaying) {
      // Only closed historical bars ever reach the chart in this branch.
      const session = new ReplaySession(symbol, timeframe, {
        onReset: (candles) => {
          show.onReset(candles);
          useReplay.getState().settle(symbol, candles, timeframeSeconds(requireTimeframe(timeframe)));
        },
        onMerge: (candles) => show.onMerge(candles),
        onShift: (now, firstBar) => {
          useReplay.setState({ now });
          const zone = useWorkspace.getState().chart.settings.timezone;
          useWorkspace.getState().notify(
            `This broker has no ${timeframeLabel(timeframe)} history before ${formatTime(firstBar, zone, false)}, so replay starts there.`,
          );
        },
        onUpdate: (candle, candles) => {
          show.onUpdate(candle, candles);
          useReplay.getState().settle(symbol, [candle], timeframeSeconds(requireTimeframe(timeframe)));
        },
        // The open bar develops from finer bars; it is not closed, so it settles nothing.
        onForming: (candle, candles) => show.onUpdate(candle, candles),
        onInfo: (info) => setPane(index, { feed: info }),
      });
      setPane(index, { replay: session });
      void session.load(useReplay.getState().now);
      const unsubscribe = useReplay.subscribe((state, previous) => {
        if (state.status === 'on' && state.now !== previous.now) session.seek(state.now);
      });
      return () => {
        unsubscribe();
        session.dispose();
        setPane(index, { replay: null });
      };
    }

    const next = new ChartFeed(symbol, timeframe, {
      ...show,
      onQuote: (bid, ask) => {
        view.setQuote(bid, ask);
        setPane(index, { quote: { bid, ask } });
      },
      onInfo: (info) => {
        view.setLive(info.status === 'live' || info.status === 'polling');
        setPane(index, { feed: info });
      },
    });
    feed.current = next;
    void next.start();
    return () => {
      next.dispose();
      feed.current = null;
    };
  }, [symbol, timeframe, replaying, index]);

  const activate = () => useWorkspace.getState().setActivePane(index);
  const toggleFocus = () => { if (!tool && !picking && !zooming && (focused || hasStudies)) setFocused((v) => !v); };
  // Browsers do not send a double click for a double tap on a surface that handles touch itself.
  const tap = (e: React.PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    const now = Date.now();
    const last = lastTap.current;
    if (now - last.at < 320 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 30) {
      lastTap.current = { at: 0, x: 0, y: 0 };
      toggleFocus();
    } else lastTap.current = { at: now, x: e.clientX, y: e.clientY };
  };

  return (
    <section
      ref={area}
      aria-label={`${market.ticker} chart`}
      data-symbol={symbol}
      data-active={active}
      // The legend and toolbar over the chart follow the chart's theme, not the interface's.
      data-theme={tone}
      style={canvas ? ({ backgroundColor: canvas.background, '--ink': canvas.text } as React.CSSProperties) : undefined}
      onPointerDownCapture={activate}
      onFocusCapture={activate}
      className={`relative min-h-0 min-w-0 overflow-hidden bg-panel text-ink ${multiple ? `border ${active ? 'border-accent' : 'border-transparent'}` : ''}`}
    >
      <div ref={host} data-testid="chart" data-price-surface onDoubleClick={toggleFocus} onPointerUp={tap} className={`absolute inset-0 touch-none ${picking ? '!cursor-crosshair [&_*]:!cursor-crosshair' : ''}`} />
      {!picking && !tool && !zooming && (
        <PriceAxisAdd area={area} view={controller} symbol={symbol} replaying={replaying} />
      )}
      <Legend pane={index} />
      {focused && (
        <button type="button" onClick={() => setFocused(false)} data-tip="Show indicators again (or double-tap the chart)"
          className="absolute bottom-8 left-2 z-10 flex h-7 cursor-pointer items-center gap-1.5 rounded border border-line bg-raised/90 px-2 text-xs text-mute hover:text-ink">
          <Eye size={14} strokeWidth={1.6} aria-hidden /> Indicators hidden
        </button>
      )}
      <LatestButton pane={index} />
      <AlertOverlay view={controller} symbol={symbol} />
      <StatusOverlay pane={index} />
      {active && <DrawingEditor />}
      {active && tool && !picking && (
        <div role="toolbar" aria-label={`${DRAWING_META[tool].label} tool`}
          className="anim-fade absolute top-[6.25rem] left-2 z-20 flex w-max items-center gap-1 rounded-lg border border-line bg-raised p-1 pl-2.5 shadow-lg shadow-black/25">
          <span className="pr-1 text-xs text-mute select-none">{DRAWING_META[tool].label}</span>
          <DrawingTemplatesMenu type={tool} variant="text" />
        </div>
      )}
    </section>
  );
}
