import {
  AreaSeries, BarSeries, BaselineSeries, CandlestickSeries, createChart, createTextWatermark,
  CrosshairMode, HistogramSeries, LastPriceAnimationMode, LineSeries, LineStyle, PriceScaleMode,
  type IChartApi, type IPriceLine, type ISeriesApi, type Logical, type MouseEventParams,
  type SeriesType, type Time, type UTCTimestamp,
} from 'lightweight-charts';
import { visibleOn } from '@/lib/drawings/visibility';
import { heikinAshiBar, isSynthetic, transformCandles, type ChartType } from '@/lib/charttypes/transforms';
import { timeToIndex } from '@/lib/drawings/geometry';
import type { CursorMode, Drawing } from '@/lib/drawings/model';
import { periodKey } from '@/lib/indicators/priceAction';
import { getIndicator, sanitizeParams } from '@/lib/indicators/registry';
import type { IndicatorDef, IndicatorInstance, IndicatorOutput, PlotDef } from '@/lib/indicators/types';
import { nextBarTime, requireTimeframe, timeframeSeconds, type Timeframe } from '@/lib/market/timeframes';
import type { Candle } from '@/lib/market/types';
import { barsThrough, type ScriptRender, type ShapeOutput } from '@/lib/script/output';
import { KagiView, PointFigureView } from './customSeries';
import { AlertLines } from './AlertLines';
import { DrawingLayer, type ContextRequest, type DrawingState } from './DrawingLayer';
import { formatCountdown, formatTick, formatTime } from './format';
import { CanvasLayer } from './primitives';
import { candleOptions, chartColors, type CandleStyle, type CanvasStyle, type Tone } from './appearance';
import { withAlpha, type ChartColors } from './theme';

export interface ChartConfig {
  chartType: ChartType;
  timeframe: string;
  symbolLabel: string;
  precision: number;
  /** The chart's own theme, apart from the interface. */
  theme: Tone;
  candles?: CandleStyle;
  canvas?: CanvasStyle;
  forexDay: boolean;
  timezone: string;
  scale: 'normal' | 'log' | 'percent';
  grid: boolean;
  watermark: boolean;
  sessionBreaks: boolean;
  countdown: boolean;
  bidAsk: boolean;
  boxSize: number;
  cursor: CursorMode;
  /** Momentum scrolling and the pulse on a live line. */
  animations: boolean;
  /** Price size of a pip; 0 where pips do not apply. */
  pip: number;
}

export interface LegendData {
  candle: Candle | null;
  previousClose: number | null;
  indicators: Record<string, Array<{ key: string; label: string; color: string; value: number }>>;
}

export interface ChartEvents {
  onLegend(data: LegendData): void;
  onNeedHistory(): void;
  onDrawings(drawings: Drawing[]): void;
  onSelect(id: string | null): void;
  onSelectMany(ids: string[]): void;
  onToolDone(): void;
  onEditDrawing(id: string): void;
  onContextMenu(request: ContextRequest): void;
  onZoomDone(): void;
  /** The pointer moved to a bar time, or left the chart. */
  onCrosshair(time: number | null): void;
  /** A bar was clicked, used to pick a replay start. */
  onClickBar(time: number): void;
  /** An alert line was dragged to a new price. */
  onMoveAlert(id: string, price: number): void;
  onEditAlert(id: string): void;
}

export interface PricePoint {
  /** Pixels from the top of the chart. */
  y: number;
  price: number;
  /** Bar under the pointer, or the newest one. */
  time: number;
  /** Width of the right price scale. */
  axisWidth: number;
}

interface ActiveIndicator {
  instance: IndicatorInstance;
  def: IndicatorDef;
  output: IndicatorOutput;
  series: Map<string, ISeriesApi<SeriesType>>;
}

const DEFAULT_VISIBLE = 140;
/** Column charts need room for their glyphs. */
const BAR_PIXELS: Partial<Record<ChartType, number>> = { kagi: 14, pnf: 16 };
const ts = (time: number) => time as UTCTimestamp;

/** Whether the view is away from the latest price, and the size of the scales around the chart. */
export interface AwayState { away: boolean; right: number; bottom: number }

export class ChartController {
  private chart: IChartApi;
  private config: ChartConfig;
  private colors: ChartColors;
  private tf: Timeframe;
  private raw: Candle[] = [];
  private display: Candle[] = [];
  private main: ISeriesApi<SeriesType> | null = null;
  private overlay: CanvasLayer | null = null;
  private watermark: { detach(): void } | null = null;
  private indicators: IndicatorInstance[] = [];
  private active: ActiveIndicator[] = [];
  private quoteLines: { bid: IPriceLine; ask: IPriceLine } | null = null;
  private quote: { bid: number | null; ask: number | null } = { bid: null, ask: null };
  private hoverIndex: number | null = null;
  private renderedCount = 0;
  private live = false;
  /** A drawing or zoom tool is in use, which shows the crosshair with any pointer. */
  private aiming = false;
  private scripts: ScriptRender[] = [];
  private scriptSeries: Array<Array<ISeriesApi<SeriesType>>> = [];
  /** True while the pointer is over this chart and others mirror it. */
  private sharing = false;
  /** Time label for the crosshair where there is no bar, which the library leaves blank. */
  private ghost: HTMLDivElement;
  private throttle: ReturnType<typeof setTimeout> | null = null;
  private clock: ReturnType<typeof setInterval>;
  readonly drawings: DrawingLayer;
  readonly alerts: AlertLines;
  /** The line held under a control such as the "+" button. */
  private guide: IPriceLine | null = null;

  constructor(
    private container: HTMLElement,
    config: ChartConfig,
    private events: ChartEvents,
  ) {
    this.config = config;
    this.colors = chartColors(config.theme, config.canvas, config.candles);
    this.tf = requireTimeframe(config.timeframe);
    // The gap after the newest bar is set once: applying it again with other options
    // would pull a scrolled chart back.
    this.chart = createChart(container, { autoSize: true, timeScale: { rightOffset: 8 } });
    this.drawings = new DrawingLayer(container, {
      chart: () => this.chart,
      series: () => this.main,
      candles: () => this.display,
      visible: (drawing) => visibleOn(drawing.visibility, this.tf, this.config.chartType),
      step: () => timeframeSeconds(this.tf),
      colors: () => this.colors,
      precision: () => this.config.precision,
      pip: () => this.config.pip,
      cursor: () => this.config.cursor,
      formatTime: (time) => formatTime(time, this.config.timezone, this.daily, this.tf.unit === 's'),
      onContextMenu: (request) => events.onContextMenu(request),
      onZoomDone: () => events.onZoomDone(),
      onEdit: (id) => events.onEditDrawing(id),
      refresh: () => this.overlay?.refresh(),
      onChange: (d) => events.onDrawings(d),
      onSelect: (id) => events.onSelect(id),
      onSelectMany: (ids) => events.onSelectMany(ids),
      onToolDone: () => events.onToolDone(),
      held: () => this.alerts.dragging,
      claimed: (x, y, pointerType) => this.alerts.covers(x, y, pointerType),
    });
    // Listens after the drawings, so a drawing under the pointer wins over an alert line.
    this.alerts = new AlertLines(container, {
      chart: () => this.chart,
      series: () => this.main,
      precision: () => this.config.precision,
      color: () => this.colors.accent,
      free: () => !this.drawings.engaged,
      hold: (held) => this.drawings.holdChart(held),
      onMove: (id, price) => events.onMoveAlert(id, price),
      onEdit: (id) => events.onEditAlert(id),
    });
    this.ghost = document.createElement('div');
    this.ghost.setAttribute('aria-hidden', 'true');
    Object.assign(this.ghost.style, {
      position: 'absolute', display: 'none', zIndex: '3', pointerEvents: 'none', whiteSpace: 'nowrap', color: '#ffffff',
      font: '12px "IBM Plex Sans Variable", system-ui, sans-serif', padding: '0 8px', alignItems: 'center',
    });
    if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
    container.appendChild(this.ghost);
    this.chart.subscribeCrosshairMove(this.handleCrosshair);
    this.chart.subscribeClick((param) => {
      const bar = param.logical === undefined ? undefined : this.display[Math.round(param.logical)];
      if (bar) this.events.onClickBar(bar.time);
    });
    this.chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
      if (range && range.from < 60 && this.raw.length) this.events.onNeedHistory();
      this.tellAway();
    });
    this.clock = setInterval(() => this.updateCountdown(), 1000);
    this.applyOptions();
    this.rebuild();
  }

  destroy() {
    this.stopGlide();
    clearInterval(this.clock);
    if (this.throttle) clearTimeout(this.throttle);
    this.alerts.destroy();
    this.drawings.destroy();
    this.ghost.remove();
    this.chart.remove();
  }

  setConfig(next: ChartConfig) {
    const prev = this.config;
    this.config = next;
    this.colors = chartColors(next.theme, next.canvas, next.candles);
    this.tf = requireTimeframe(next.timeframe);
    this.applyOptions();
    const structural: Array<keyof ChartConfig> = [
      'chartType', 'theme', 'candles', 'canvas', 'precision', 'boxSize', 'watermark', 'symbolLabel', 'forexDay', 'timeframe',
      'animations',
    ];
    if (structural.some((key) => prev[key] !== next[key])) {
      const sameBars = prev.chartType === next.chartType && prev.boxSize === next.boxSize;
      this.rebuild(sameBars);
      // A different bar construction makes the old scroll position meaningless.
      if (!sameBars) this.showRecent();
      this.drawings.relabel();
    } else {
      this.syncQuoteLines();
      this.updateCountdown();
      this.overlay?.refresh();
    }
    if (prev.cursor !== next.cursor) this.drawings.setCursor();
  }

  setIndicators(instances: IndicatorInstance[]) {
    this.indicators = instances;
    this.rebuild(true);
  }

  /** Whole new series: also resets the view to the most recent bars. */
  reset(candles: Candle[]) {
    this.raw = candles;
    this.hoverIndex = null;
    this.rebuild(false);
    this.showRecent();
  }

  /** Older history or corrected bars; the view stays where it is. */
  merge(candles: Candle[]) {
    const first = !this.raw.length;
    this.raw = candles;
    this.setAllData();
    if (first) this.showRecent();
  }

  update(candle: Candle, candles: Candle[]) {
    this.raw = candles;
    const type = this.config.chartType;
    if (isSynthetic(type)) return this.defer(() => this.setAllData(), 500);
    let shown = candle;
    if (type === 'heikin') {
      const last = this.display[this.display.length - 1];
      if (last && last.time === candle.time) {
        shown = heikinAshiBar(candle, this.display[this.display.length - 2]);
        this.display[this.display.length - 1] = shown;
      } else {
        shown = heikinAshiBar(candle, last);
        this.display.push(shown);
      }
    } else {
      this.display = candles;
    }
    this.main?.update(this.mainPoint(shown, this.display.length - 1) as never);
    this.syncQuoteLines();
    this.defer(() => this.refreshIndicators(), 250);
  }

  setQuote(bid: number | null, ask: number | null) {
    this.quote = { bid, ask };
    this.syncQuoteLines();
  }

  /** The price at a screen height of the main pane, rounded to the market's precision. */
  priceAt(clientY: number): PricePoint | null {
    if (!this.main || !this.display.length) return null;
    const y = clientY - this.container.getBoundingClientRect().top;
    if (y < 0 || y > this.chart.paneSize(0).height) return null;
    const price = this.main.coordinateToPrice(y);
    if (price === null || !Number.isFinite(price)) return null;
    const factor = 10 ** this.config.precision;
    return {
      y,
      price: Math.round(price * factor) / factor,
      time: this.display[this.hoverIndex ?? -1]?.time ?? this.display[this.display.length - 1].time,
      axisWidth: this.chart.priceScale('right').width(),
    };
  }

  /**
   * Keeps the price under the pointer marked while it rests on a control over
   * the chart. The line is drawn separately, so it shows with either pointer.
   */
  holdCrosshair(point: PricePoint) {
    if (!this.main) return;
    this.chart.setCrosshairPosition(point.price, ts(point.time), this.main);
    const color = this.config.canvas?.crosshair ?? '#758696';
    const options = { price: point.price, color, axisLabelColor: this.config.canvas?.crosshair ?? '#4c525e' };
    if (this.guide) this.guide.applyOptions(options);
    else {
      this.guide = this.main.createPriceLine({
        ...options, lineWidth: 1, lineStyle: LineStyle.LargeDashed, axisLabelVisible: true,
      });
    }
  }

  releaseCrosshair() {
    if (!this.guide) return;
    this.main?.removePriceLine(this.guide);
    this.guide = null;
    this.chart.clearCrosshairPosition();
  }

  setLive(live: boolean) {
    this.live = live;
    this.updateCountdown();
  }

  /** Draws the output of user scripts. Series are reused when only data changed. */
  setScripts(renders: ScriptRender[]) {
    const shape = (list: ScriptRender[]) =>
      JSON.stringify(list.map((r) => [r.uid, r.overlay, r.plots.map((p) => [p.style, p.color, p.width]), r.levels]));
    const same = shape(renders) === shape(this.scripts);
    this.scripts = renders;
    if (!same) return this.rebuild(true);
    this.fillScripts();
  }

  /** Mirrors another chart's crosshair at the bar containing `time`. */
  showCrosshair(time: number | null) {
    let low = 0;
    let high = this.display.length;
    while (time !== null && low < high) {
      const mid = (low + high) >> 1;
      if (this.display[mid].time <= time) low = mid + 1;
      else high = mid;
    }
    const bar = time === null ? undefined : this.display[low - 1];
    if (bar && this.main) this.chart.setCrosshairPosition(bar.close, ts(bar.time), this.main);
    else this.chart.clearCrosshairPosition();
  }

  /** The bars on screen, as received from the data source. */
  get bars(): readonly Candle[] {
    return this.raw;
  }

  fit() {
    this.chart.timeScale().fitContent();
    this.chart.priceScale('right').applyOptions({ autoScale: true });
  }

  /** Shows from a time to the newest bar; null shows everything loaded. */
  showRange(from: number | null) {
    const n = this.display.length;
    if (!n) return;
    const first = from === null ? 0 : this.indexAt(from);
    this.chart.timeScale().setVisibleLogicalRange({ from: first - 0.5, to: n + 3 });
    this.chart.priceScale('right').applyOptions({ autoScale: true });
  }

  /** Centres the view on a time, keeping the current zoom. */
  showAt(time: number) {
    if (!this.display.length) return;
    const range = this.chart.timeScale().getVisibleLogicalRange();
    const half = range ? (range.to - range.from) / 2 : DEFAULT_VISIBLE / 2;
    let index = this.indexAt(time);
    // A time inside a bar belongs to that bar, not to the next one.
    if (index > 0 && this.display[index].time > time && this.display[index - 1].time + timeframeSeconds(this.tf) > time) index -= 1;
    this.chart.timeScale().setVisibleLogicalRange({ from: index - half, to: index + half });
    this.chart.priceScale('right').applyOptions({ autoScale: true });
  }

  /**
   * The time at the middle of the view, or null while the view follows the latest price. A timeframe change uses it to come back to the same place instead of the latest bars.
   */
  /** Whether a view whose right edge is at logical position `to` has left the latest price behind. */
  private isAway(to: number, n: number): boolean {
    return !(to >= n - 1 && to <= n + 12);
  }

  private awayListeners = new Set<(state: AwayState) => void>();
  private awayState: AwayState = { away: false, right: 0, bottom: 0 };

  private tellAway() {
    if (!this.awayListeners.size) return;
    const n = this.display.length;
    const range = this.chart.timeScale().getVisibleLogicalRange();
    const next: AwayState = {
      away: Boolean(n && range && this.isAway(range.to, n)),
      right: this.chart.priceScale('right').width(),
      bottom: this.chart.timeScale().height(),
    };
    const was = this.awayState;
    if (was.away === next.away && was.right === next.right && was.bottom === next.bottom) return;
    this.awayState = next;
    for (const listener of this.awayListeners) listener(next);
  }

  /**
   * Tells the listener whether the view has moved away from the latest price, with the size of the price
   * and time scales so a button can sit just inside them. Returns the way to stop listening.
   */
  onAway(listener: (state: AwayState) => void): () => void {
    this.awayListeners.add(listener);
    this.tellAway();
    return () => { this.awayListeners.delete(listener); };
  }

  viewTime(): number | null {
    const n = this.display.length;
    const range = this.chart.timeScale().getVisibleLogicalRange();
    // The view follows the latest price when its right edge is at the newest bar plus the usual margin
    // (showRecent leaves 8 bars). A wide view centred on an older date also shows the newest bar, so
    // the newest bar being on screen is not enough to tell.
    if (!n || !range || !this.isAway(range.to, n)) return null;
    const middle = Math.min(n - 1, Math.max(0, Math.round((range.from + range.to) / 2)));
    return this.display[middle].time;
  }

  get autoScale(): boolean {
    return this.chart.priceScale('right').options().autoScale;
  }

  setAutoScale(autoScale: boolean) {
    this.chart.priceScale('right').applyOptions({ autoScale });
  }

  /** Index of the first displayed bar at or after a time, capped at the newest. */
  private indexAt(time: number): number {
    let low = 0;
    let high = this.display.length - 1;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (this.display[mid].time < time) low = mid + 1;
      else high = mid;
    }
    return low;
  }

  private glide = 0;

  private stopGlide() {
    if (this.glide) cancelAnimationFrame(this.glide);
    this.glide = 0;
  }

  /**
   * Moves the view to the newest bar and keeps its zoom: a chart zoomed out all the way stays zoomed out,
   * and the view slides there instead of jumping. Touching or scrolling the chart stops the slide.
   * With motion turned off it moves at once.
   */
  scrollToLatest() {
    const n = this.display.length;
    const start = this.chart.timeScale().getVisibleLogicalRange();
    if (!n || !start) return;
    this.stopGlide();
    this.chart.priceScale('right').applyOptions({ autoScale: true });
    const width = start.to - start.from;
    const target = () => {
      const last = this.display.length;
      return { from: last + 8 - width, to: last + 8 };
    };
    const reduced = document.documentElement.dataset.motion === 'off' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const distance = Math.abs(target().to - start.to);
    if (reduced || distance < 1) { this.chart.timeScale().setVisibleLogicalRange(target()); return; }
    // Longer trips take longer, up to about half a second.
    const duration = Math.min(550, 260 + distance * 1.2);
    const began = performance.now();
    const stop = () => {
      this.stopGlide();
      this.container.removeEventListener('pointerdown', stop, true);
      this.container.removeEventListener('wheel', stop, true);
    };
    this.container.addEventListener('pointerdown', stop, true);
    this.container.addEventListener('wheel', stop, true);
    const frame = (now: number) => {
      const t = Math.min(1, (now - began) / duration);
      const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      const end = target();
      const from = start.from + (end.from - start.from) * eased;
      this.chart.timeScale().setVisibleLogicalRange({ from, to: from + width });
      if (t < 1) this.glide = requestAnimationFrame(frame);
      else stop();
    };
    this.glide = requestAnimationFrame(frame);
  }

  showRecent() {
    this.stopGlide();
    const n = this.display.length;
    if (!n) return;
    const pixels = BAR_PIXELS[this.config.chartType] ?? 8;
    const wide = Math.min(DEFAULT_VISIBLE, Math.max(40, Math.floor(this.container.clientWidth / pixels)));
    this.chart.timeScale().setVisibleLogicalRange({ from: n - wide, to: n + 8 });
    this.chart.priceScale('right').applyOptions({ autoScale: true });
  }

  screenshot(title: string): HTMLCanvasElement {
    const shot = this.chart.takeScreenshot(true, false);
    const scale = shot.width / Math.max(1, this.container.clientWidth);
    const header = Math.round(34 * scale);
    const out = document.createElement('canvas');
    out.width = shot.width;
    out.height = shot.height + header;
    const ctx = out.getContext('2d')!;
    ctx.fillStyle = this.colors.background;
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.fillStyle = this.colors.text;
    ctx.font = `600 ${Math.round(13 * scale)}px "IBM Plex Sans Variable", system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.fillText(title, 12 * scale, header / 2);
    ctx.drawImage(shot, 0, header);
    return out;
  }

  /** Displayed bars with indicator values, for CSV export. */
  exportRows(): { header: string[]; rows: Array<Array<string | number>> } {
    const columns = this.active.flatMap((a) =>
      a.def.plots.map((plot) => ({
        name: `${a.def.short} ${plot.label} (${a.instance.uid.slice(0, 4)})`,
        values: a.output.plots[plot.key],
        shift: a.output.shifts?.[plot.key] ?? 0,
      })),
    );
    return {
      header: ['time_utc', 'open', 'high', 'low', 'close', 'volume', ...columns.map((c) => c.name)],
      rows: this.display.map((c, i) => [
        new Date(c.time * 1000).toISOString(), c.open, c.high, c.low, c.close, c.volume,
        ...columns.map((col) => {
          const v = col.values[i - col.shift];
          return Number.isFinite(v) ? v : '';
        }),
      ]),
    };
  }

  private get newestTime() {
    return this.raw[this.raw.length - 1]?.time ?? -Infinity;
  }

  private get daily() {
    return this.tf.unit === 'D' || this.tf.unit === 'W' || this.tf.unit === 'M';
  }

  /** The arrow pointer hides the crosshair, except while placing a drawing. */
  private get crosshairVisible() {
    return this.config.cursor === 'cross' || this.aiming;
  }

  /** Chart movement is smoothed unless switched off here or on the device. */
  private get motion() {
    return this.config.animations && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  /** Only the crosshair: choosing a tool changes it, and must not touch the scales. */
  private applyCrosshair() {
    const hairs = { color: this.config.canvas?.crosshair ?? '#758696', labelBackgroundColor: this.config.canvas?.crosshair ?? '#4c525e' };
    this.chart.applyOptions({
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { ...hairs, visible: this.crosshairVisible, labelVisible: this.crosshairVisible },
        horzLine: { ...hairs, visible: this.crosshairVisible, labelVisible: this.crosshairVisible },
      },
    });
  }

  private applyOptions() {
    const c = this.colors;
    const { timezone, scale, grid, canvas } = this.config;
    // The library's own crosshair colour is used unless one was chosen.
    const hairs = { color: canvas?.crosshair ?? '#758696', labelBackgroundColor: canvas?.crosshair ?? '#4c525e' };
    const daily = this.daily;
    const seconds = this.tf.unit === 's';
    const animate = this.motion;
    this.chart.applyOptions({
      layout: {
        background: { color: c.background }, textColor: c.text, fontSize: 12,
        fontFamily: '"IBM Plex Sans Variable", system-ui, sans-serif',
        // The on-chart logo is off by request. The licence attribution lives on /about.
        attributionLogo: false,
        panes: { separatorColor: '#000000', separatorHoverColor: withAlpha(c.accent, 0.25) },
      },
      grid: {
        vertLines: { color: c.grid, visible: grid },
        horzLines: { color: c.grid, visible: grid },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { ...hairs, visible: this.crosshairVisible, labelVisible: this.crosshairVisible },
        horzLine: { ...hairs, visible: this.crosshairVisible, labelVisible: this.crosshairVisible },
      },
      rightPriceScale: { borderColor: c.border },
      // Momentum after a drag; touch screens expect it either way.
      kineticScroll: { mouse: animate, touch: true },
      timeScale: {
        borderColor: c.border, timeVisible: !daily, secondsVisible: seconds, minBarSpacing: 0.15,
        tickMarkFormatter: (time: Time, kind: number) => formatTick(time as number, kind, timezone, daily),
      },
      localization: { timeFormatter: (time: Time) => formatTime(time as number, timezone, daily, seconds) },
    });
    this.chart.priceScale('right').applyOptions({
      mode: scale === 'log' ? PriceScaleMode.Logarithmic : scale === 'percent' ? PriceScaleMode.Percentage : PriceScaleMode.Normal,
    });
  }

  private rebuild(keepView = true) {
    const range = keepView ? this.chart.timeScale().getVisibleLogicalRange() : null;
    this.watermark?.detach();
    this.watermark = null;
    for (const group of this.scriptSeries) for (const s of group) this.chart.removeSeries(s);
    this.scriptSeries = [];
    // Indicators go first so removing the main series cannot shift pane order.
    for (const a of this.active) for (const s of a.series.values()) this.chart.removeSeries(s);
    this.active = [];
    if (this.main) this.chart.removeSeries(this.main);
    this.quoteLines = null;
    this.guide = null;

    this.main = this.createMain();
    this.overlay = new CanvasLayer((ctx, width, height) => {
      this.paintBackdrop(ctx, height);
      for (const script of this.scripts) {
        if (script.overlay) this.paintShapes(ctx, script, this.main!);
      }
      this.drawings.paint(ctx, width, height);
      this.publishView(height);
      // Reported after the paint, so listeners may safely update the page.
      queueMicrotask(() => this.alerts.report());
    });
    this.overlay.labels = { price: this.drawings.priceLabels, time: this.drawings.timeLabels };
    this.main.attachPrimitive(this.overlay);
    this.createScripts(this.createIndicators());
    // Vertical lines continue through every indicator pane.
    this.chart.panes().forEach((pane, i) => {
      const holder = i > 0 ? pane.getSeries()[0] : undefined;
      holder?.attachPrimitive(new CanvasLayer((ctx, width, height) => this.drawings.paintVerticalLines(ctx, width, height), 'bottom'));
    });
    this.setAllData();
    this.fillScripts();
    this.alerts.attach();
    if (this.config.watermark) {
      this.watermark = createTextWatermark(this.chart.panes()[0], {
        lines: [{ text: this.config.symbolLabel, color: withAlpha(this.colors.muted, 0.14), fontSize: 52, fontStyle: 'bold' }],
      });
    }
    if (range) this.chart.timeScale().setVisibleLogicalRange(range);
  }

  private createMain(): ISeriesApi<SeriesType> {
    const c = this.colors;
    const { precision, chartType, candles } = this.config;
    const line = candles?.line ?? c.accent;
    const base = { priceFormat: { type: 'price' as const, precision, minMove: 1 / 10 ** precision } };
    // A pulse on the newest point of a line, while prices are coming in.
    const pulse = { lastPriceAnimation: this.motion ? LastPriceAnimationMode.OnDataUpdate : LastPriceAnimationMode.Disabled };
    switch (chartType) {
      case 'bars':
        return this.chart.addSeries(BarSeries, { ...base, upColor: c.up, downColor: c.down, thinBars: false });
      case 'line':
        return this.chart.addSeries(LineSeries, { ...base, ...pulse, color: line, lineWidth: 2 });
      case 'area':
        return this.chart.addSeries(AreaSeries, { ...base, ...pulse, lineColor: line, lineWidth: 2, topColor: withAlpha(line, 0.32), bottomColor: withAlpha(line, 0.02) });
      case 'baseline':
        return this.chart.addSeries(BaselineSeries, {
          ...base, ...pulse, topLineColor: c.up, bottomLineColor: c.down,
          topFillColor1: withAlpha(c.up, 0.28), topFillColor2: withAlpha(c.up, 0.03),
          bottomFillColor1: withAlpha(c.down, 0.03), bottomFillColor2: withAlpha(c.down, 0.28),
        });
      case 'kagi':
      case 'pnf':
        return this.chart.addCustomSeries(chartType === 'kagi' ? new KagiView() : new PointFigureView(), {
          ...base, upColor: c.up, downColor: c.down, color: c.muted,
        }) as unknown as ISeriesApi<SeriesType>;
      default:
        return this.chart.addSeries(CandlestickSeries, { ...base, ...candleOptions(c, candles) });
    }
  }

  private mainPoint(bar: Candle, index: number) {
    const time = ts(bar.time);
    switch (this.config.chartType) {
      case 'line':
      case 'area':
      case 'baseline':
        return { time, value: bar.close };
      case 'hollow': {
        // Colour follows the change from the previous close; filling follows the bar itself.
        const rising = bar.close >= (this.display[index - 1]?.close ?? bar.open);
        const look = candleOptions(this.colors, this.config.candles);
        const fill = rising ? this.colors.up : this.colors.down;
        return {
          ...bar, time,
          color: bar.close >= bar.open || this.config.candles?.body === false ? 'transparent' : fill,
          borderColor: rising ? look.borderUpColor : look.borderDownColor,
          wickColor: rising ? look.wickUpColor : look.wickDownColor,
        };
      }
      default:
        return { ...bar, time };
    }
  }

  private setAllData() {
    this.display = transformCandles(this.config.chartType, this.raw, this.config.boxSize);
    if (!this.main) return;
    if (this.config.chartType === 'baseline' && this.display.length) {
      const recent = this.display.slice(-DEFAULT_VISIBLE).map((c) => c.close);
      this.main.applyOptions({ baseValue: { type: 'price', price: (Math.max(...recent) + Math.min(...recent)) / 2 } } as never);
    }
    this.main.setData(this.display.map((bar, i) => this.mainPoint(bar, i)) as never);
    this.renderedCount = -1;
    this.refreshIndicators();
    this.syncQuoteLines();
    this.updateCountdown();
  }

  /** Returns the number of separate panes used. */
  private createIndicators(): number {
    let pane = 0;
    for (const instance of this.indicators) {
      const def = getIndicator(instance.type);
      if (!def) continue;
      const separate = def.pane === 'separate';
      const unsupported = def.timeBased && isSynthetic(this.config.chartType);
      if (unsupported || (separate && instance.hidden)) {
        this.active.push({ instance, def, output: { plots: {} }, series: new Map() });
        continue;
      }
      if (separate) pane += 1;
      const series = new Map<string, ISeriesApi<SeriesType>>();
      for (const plot of def.plots) {
        const style = instance.styles[plot.key] ?? {};
        const visible = !instance.hidden && style.visible !== false;
        series.set(plot.key, this.createPlot(def, plot, style.color ?? plot.color, style.width ?? plot.width ?? 1, visible, separate ? pane : 0));
      }
      const first = series.values().next().value;
      if (separate && first) {
        for (const level of def.levels ?? []) {
          first.createPriceLine({ price: level, color: withAlpha(this.colors.muted, 0.55), lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false });
        }
      }
      const active: ActiveIndicator = { instance, def, output: { plots: {} }, series };
      if (first && def.fills && !instance.hidden) {
        first.attachPrimitive(new CanvasLayer((ctx, width) => this.paintFills(ctx, width, active), 'bottom'));
      }
      this.active.push(active);
    }
    return pane;
  }

  private createScripts(usedPanes: number) {
    let pane = usedPanes;
    for (const script of this.scripts) {
      const target = script.overlay ? 0 : (pane += 1);
      const format = script.overlay
        ? { priceFormat: { type: 'price' as const, precision: this.config.precision, minMove: 1 / 10 ** this.config.precision } }
        : {};
      const group: Array<ISeriesApi<SeriesType>> = script.plots.map((plot) => {
        const common = { color: plot.color, priceLineVisible: false, lastValueVisible: !script.overlay, ...format };
        if (plot.style === 'histogram' || plot.style === 'columns') return this.chart.addSeries(HistogramSeries, common, target);
        return this.chart.addSeries(LineSeries, {
          ...common,
          lineWidth: plot.width,
          crosshairMarkerVisible: false,
          ...(plot.style === 'step' ? { lineType: 1 } : {}),
          ...(plot.style === 'circles' ? { lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: plot.width + 1 } : {}),
        }, target);
      });
      // A pane with only levels or shapes still needs a series to hold them.
      if (!group.length && !script.overlay) {
        group.push(this.chart.addSeries(LineSeries, { lineVisible: false, lastValueVisible: false, priceLineVisible: false }, target));
      }
      const holder = group[0] ?? this.main!;
      for (const level of script.levels) {
        holder.createPriceLine({ price: level.price, color: level.color, title: level.title, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false });
      }
      if (!script.overlay) {
        holder.attachPrimitive(new CanvasLayer((ctx) => {
          const current = this.scripts.find((r) => r.uid === script.uid);
          if (current) this.paintShapes(ctx, current, holder);
        }));
      }
      this.scriptSeries.push(group);
    }
    this.chart.panes().forEach((p, i) => p.setStretchFactor(i === 0 ? 3.4 : 1));
  }

  private fillScripts() {
    const last = this.newestTime;
    this.scripts.forEach((script, i) => {
      const times = script.times.slice(0, barsThrough(script.times, last));
      script.plots.forEach((plot, j) => {
        this.scriptSeries[i]?.[j]?.setData(times.map((time, k) => {
          const value = plot.values[k];
          if (!Number.isFinite(value)) return { time: ts(time) };
          return plot.colors?.[k] ? { time: ts(time), value, color: plot.colors[k] } : { time: ts(time), value };
        }) as never);
      });
      // Holder series for panes without plots.
      if (!script.plots.length && !script.overlay) {
        this.scriptSeries[i]?.[0]?.setData(times.map((time) => ({ time: ts(time), value: script.levels[0]?.price ?? 0 })) as never);
      }
    });
    this.overlay?.refresh();
  }

  private paintShapes(ctx: CanvasRenderingContext2D, script: ScriptRender, series: ISeriesApi<SeriesType>) {
    const range = this.chart.timeScale().getVisibleLogicalRange();
    if (!range || !this.display.length) return;
    const step = timeframeSeconds(this.tf);
    const at = (index: number) => timeToIndex(this.display, script.times[index] ?? 0, step);
    const half = Math.max(1, (this.x(1) - this.x(0)) / 2);
    const known = barsThrough(script.times, this.newestTime);
    for (const back of script.backgrounds) {
      if (back.index >= known) continue;
      const index = at(back.index);
      if (index < range.from - 1 || index > range.to + 1) continue;
      ctx.fillStyle = back.color;
      ctx.fillRect(this.x(index) - half, 0, half * 2, this.chart.paneSize(0).height);
    }
    ctx.font = '10px "IBM Plex Sans Variable", system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (const shape of script.shapes) {
      if (shape.index >= known) continue;
      const index = at(shape.index);
      if (index < range.from || index > range.to) continue;
      const bar = this.display[Math.round(index)];
      const price = shape.location === 'absolute' ? shape.price : shape.location === 'abovebar' ? bar?.high : bar?.low;
      const y0 = price === undefined ? null : series.priceToCoordinate(price);
      if (y0 === null) continue;
      const y = y0 + (shape.location === 'abovebar' ? -10 : shape.location === 'belowbar' ? 10 : 0);
      this.paintShape(ctx, shape, this.x(index), y);
    }
  }

  private paintShape(ctx: CanvasRenderingContext2D, shape: ShapeOutput, x: number, y: number) {
    ctx.fillStyle = shape.color;
    ctx.strokeStyle = shape.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    const up = shape.style === 'triangleup' || shape.style === 'arrowup';
    if (up || shape.style === 'triangledown' || shape.style === 'arrowdown') {
      const tip = up ? -5 : 5;
      ctx.moveTo(x, y + tip);
      ctx.lineTo(x - 5, y - tip);
      ctx.lineTo(x + 5, y - tip);
      ctx.fill();
    } else if (shape.style === 'cross') {
      ctx.moveTo(x - 4, y - 4);
      ctx.lineTo(x + 4, y + 4);
      ctx.moveTo(x + 4, y - 4);
      ctx.lineTo(x - 4, y + 4);
      ctx.stroke();
    } else if (shape.style === 'square') {
      ctx.fillRect(x - 4, y - 4, 8, 8);
    } else if (shape.style === 'circle') {
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    if (shape.text) {
      const below = shape.location === 'belowbar';
      ctx.textBaseline = shape.style === 'label' ? 'middle' : below ? 'top' : 'bottom';
      const ty = shape.style === 'label' ? y : y + (below ? 7 : -7);
      if (shape.style === 'label') {
        const w = ctx.measureText(shape.text).width + 8;
        ctx.fillRect(x - w / 2, ty - 8, w, 16);
        ctx.fillStyle = '#ffffff';
      }
      ctx.fillText(shape.text, x, ty);
    }
  }

  private createPlot(def: IndicatorDef, plot: PlotDef, color: string, width: 1 | 2 | 3, visible: boolean, pane: number): ISeriesApi<SeriesType> {
    const common = {
      color, visible, priceLineVisible: false,
      lastValueVisible: def.pane === 'separate',
      ...(def.volumeScale ? { priceScaleId: 'volume' } : {}),
      ...(def.pane === 'overlay' && !def.volumeScale
        ? { priceFormat: { type: 'price' as const, precision: this.config.precision, minMove: 1 / 10 ** this.config.precision } }
        : {}),
    };
    if (plot.style === 'histogram') {
      const series = this.chart.addSeries(HistogramSeries, common, pane);
      if (def.volumeScale) series.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
      return series;
    }
    const series = this.chart.addSeries(LineSeries, {
      ...common,
      lineWidth: width,
      crosshairMarkerVisible: false,
      ...(plot.style === 'step' ? { lineType: 1 } : {}),
      ...(plot.style === 'dots' ? { lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 1.5 } : {}),
    }, pane);
    if (def.volumeScale) series.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    return series;
  }

  private timeAt(index: number): number | null {
    if (index < 0 || !this.display.length) return null;
    if (index < this.display.length) return this.display[index].time;
    return this.display[this.display.length - 1].time + (index - this.display.length + 1) * timeframeSeconds(this.tf);
  }

  private plotPoint(a: ActiveIndicator, plot: PlotDef, index: number) {
    const values = a.output.plots[plot.key];
    const shift = a.output.shifts?.[plot.key] ?? 0;
    const time = this.timeAt(index + shift);
    if (time === null) return null;
    const value = values[index];
    if (!Number.isFinite(value)) return { time: ts(time) };
    if (plot.key === 'volume') {
      const c = this.display[index];
      return { time: ts(time), value, color: withAlpha(c.close >= c.open ? this.colors.up : this.colors.down, 0.45) };
    }
    if (a.def.id === 'macd' && plot.key === 'hist') {
      return { time: ts(time), value, color: withAlpha(value >= 0 ? this.colors.up : this.colors.down, 0.65) };
    }
    // A transparent point hides the segment that would bridge a gap.
    if (plot.breaks && !Number.isFinite(values[index + 1]) && index + 1 < values.length) {
      return { time: ts(time), value, color: 'transparent' };
    }
    return { time: ts(time), value };
  }

  private refreshIndicators() {
    // Only an unchanged bar count allows updating just the newest point.
    const incremental = this.renderedCount === this.display.length;
    this.renderedCount = this.display.length;
    const synthetic = isSynthetic(this.config.chartType);
    for (const a of this.active) {
      if (!a.series.size && !a.def.fills && a.def.plots.length) continue;
      if (a.def.timeBased && synthetic) continue;
      // Heikin Ashi keeps bar times but averages prices; levels need real ones.
      const candles = a.def.timeBased ? this.raw : this.display;
      a.output = a.def.compute(candles, sanitizeParams(a.def, a.instance.params), { forexDay: this.config.forexDay });
      for (const plot of a.def.plots) {
        const series = a.series.get(plot.key);
        if (!series) continue;
        if (incremental && !plot.breaks && !a.output.shifts?.[plot.key]) {
          const point = this.plotPoint(a, plot, candles.length - 1);
          if (point) series.update(point as never);
        } else {
          const data = [];
          for (let i = 0; i < candles.length; i += 1) {
            const point = this.plotPoint(a, plot, i);
            if (point) data.push(point);
          }
          series.setData(data as never);
        }
      }
    }
    this.overlay?.refresh();
    this.emitLegend();
  }

  /** X coordinate of a possibly fractional bar index. */
  private x(index: number): number {
    const scale = this.chart.timeScale();
    const base = Math.floor(index);
    const a = scale.logicalToCoordinate(base as Logical) ?? 0;
    if (index === base) return a;
    const b = scale.logicalToCoordinate((base + 1) as Logical) ?? a;
    return a + (b - a) * (index - base);
  }

  /**
   * The visible time range and price range as an attribute of the chart's element, so
   * tests can tell whether the view moved. Written only when it changes.
   */
  private publishView(height: number) {
    const range = this.chart.timeScale().getVisibleLogicalRange();
    const top = this.main?.coordinateToPrice(0);
    const bottom = this.main?.coordinateToPrice(height);
    if (!range || top == null || bottom == null) return;
    const text = `${range.from.toFixed(2)}|${range.to.toFixed(2)}|${(top as number).toPrecision(8)}|${(bottom as number).toPrecision(8)}`;
    if (this.container.dataset.view !== text) this.container.dataset.view = text;
  }

  private paintBackdrop(ctx: CanvasRenderingContext2D, height: number) {
    const range = this.chart.timeScale().getVisibleLogicalRange();
    if (!range || !this.display.length || !this.main) return;
    const from = Math.max(1, Math.floor(range.from));
    const to = Math.min(this.display.length - 1, Math.ceil(range.to));

    if (this.config.sessionBreaks && !this.daily && !isSynthetic(this.config.chartType)) {
      ctx.strokeStyle = withAlpha(this.colors.muted, 0.45);
      ctx.setLineDash([3, 4]);
      for (let i = from; i <= to; i += 1) {
        const a = periodKey(this.display[i - 1].time, 'day', this.config.forexDay);
        if (a === periodKey(this.display[i].time, 'day', this.config.forexDay)) continue;
        const x = (this.x(i - 1) + this.x(i)) / 2;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    const step = timeframeSeconds(this.tf);
    ctx.font = '10px "IBM Plex Sans Variable", system-ui, sans-serif';
    ctx.textBaseline = 'bottom';
    for (const a of this.active) {
      if (a.instance.hidden) continue;
      for (const box of a.output.boxes ?? []) {
        const i0 = timeToIndex(this.display, box.fromTime, step);
        const i1 = box.toTime === null ? this.display.length + 3 : timeToIndex(this.display, box.toTime, step);
        if (i1 < range.from || i0 > range.to) continue;
        const left = this.x(i0);
        const top = this.main.priceToCoordinate(box.top);
        const bottom = this.main.priceToCoordinate(box.bottom);
        if (top === null || bottom === null) continue;
        ctx.fillStyle = box.color;
        ctx.fillRect(left, top, Math.max(2, this.x(i1) - left), bottom - top);
        if (box.label) {
          ctx.fillStyle = this.colors.muted;
          ctx.fillText(box.label, left + 2, top - 1);
        }
      }
    }
  }

  private paintFills(ctx: CanvasRenderingContext2D, width: number, a: ActiveIndicator) {
    const range = this.chart.timeScale().getVisibleLogicalRange();
    const series = a.series.values().next().value;
    if (!range || !series) return;
    for (const fill of a.def.fills ?? []) {
      const upper = a.output.plots[fill.a];
      const lower = a.output.plots[fill.b];
      if (!upper || !lower) continue;
      const shift = a.output.shifts?.[fill.a] ?? 0;
      const from = Math.max(0, Math.floor(range.from) - shift - 1);
      const to = Math.min(upper.length - 1, Math.ceil(range.to) - shift + 1);
      const top: Array<[number, number]> = [];
      const bottom: Array<[number, number]> = [];
      for (let i = from; i <= to; i += 1) {
        if (!Number.isFinite(upper[i]) || !Number.isFinite(lower[i])) continue;
        const x = this.x(i + shift);
        if (x < -width || x > width * 2) continue;
        top.push([x, series.priceToCoordinate(upper[i]) ?? 0]);
        bottom.push([x, series.priceToCoordinate(lower[i]) ?? 0]);
      }
      if (top.length < 2) continue;
      ctx.fillStyle = fill.color;
      ctx.beginPath();
      top.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      for (let i = bottom.length - 1; i >= 0; i -= 1) ctx.lineTo(...bottom[i]);
      ctx.closePath();
      ctx.fill();
    }
  }

  private syncQuoteLines() {
    if (!this.main) return;
    const { bid, ask } = this.quote;
    const show = this.config.bidAsk && bid !== null && ask !== null;
    if (!show) {
      if (this.quoteLines) {
        this.main.removePriceLine(this.quoteLines.bid);
        this.main.removePriceLine(this.quoteLines.ask);
        this.quoteLines = null;
      }
      return;
    }
    if (!this.quoteLines) {
      const line = (title: string, color: string, price: number) =>
        this.main!.createPriceLine({ title, color, price, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true });
      this.quoteLines = { bid: line('Bid', this.colors.down, bid), ask: line('Ask', this.colors.accent, ask) };
    } else {
      this.quoteLines.bid.applyOptions({ price: bid });
      this.quoteLines.ask.applyOptions({ price: ask });
    }
  }

  private updateCountdown() {
    if (!this.overlay || !this.main) return;
    const last = this.display[this.display.length - 1];
    const remaining = last ? nextBarTime(last.time, this.tf) - Date.now() / 1000 : -1;
    const show = this.config.countdown && this.live && !isSynthetic(this.config.chartType) && remaining > 0;
    if (!show) {
      if (this.overlay.axis.length) {
        this.overlay.axis = [];
        this.overlay.refresh();
      }
      return;
    }
    // Read at paint time so the label follows zooming and rescaling.
    const y = () => this.main?.priceToCoordinate(last.close) ?? null;
    const color = last.close >= last.open ? this.colors.up : this.colors.down;
    const text = formatCountdown(remaining);
    this.overlay.axis = [{
      coordinate: () => (y() ?? 0) + 18,
      text: () => text,
      textColor: () => '#ffffff',
      backColor: () => color,
      visible: () => y() !== null,
    }];
    this.overlay.refresh();
  }

  /**
   * Over the empty space past the newest bar (or before the oldest) the library draws
   * no time label, so one is drawn here from the bar spacing, like the one over a bar.
   */
  private updateGhost(param: MouseEventParams) {
    const g = this.ghost;
    const index = param.logical === undefined ? null : Math.round(param.logical);
    const n = this.display.length;
    const empty = param.point && param.time === undefined && index !== null && n > 0 && this.crosshairVisible;
    const step = timeframeSeconds(this.tf);
    const time = !empty || index === null ? null : index < 0 ? this.display[0].time + index * step : this.timeAt(index);
    if (time === null || !param.point) {
      g.style.display = 'none';
      return;
    }
    const { timezone } = this.config;
    g.textContent = formatTime(time, timezone, this.daily, this.tf.unit === 's');
    g.style.display = 'flex';
    g.style.background = this.config.canvas?.crosshair ?? '#4c525e';
    const axis = this.chart.timeScale().height();
    const plot = this.container.clientWidth - this.chart.priceScale('right').width();
    g.style.height = `${axis}px`;
    g.style.top = `${this.container.clientHeight - axis}px`;
    g.style.left = `${Math.max(0, Math.min(param.point.x - g.offsetWidth / 2, plot - g.offsetWidth))}px`;
  }

  private handleCrosshair = (param: MouseEventParams) => {
    this.updateGhost(param);
    const index = param.logical === undefined || !param.point ? null : Math.round(param.logical);
    // Only real pointer movement is shared, so synced charts cannot echo each other.
    if (param.sourceEvent && index !== null) {
      this.sharing = true;
      this.events.onCrosshair(this.timeAt(index));
    } else if (this.sharing && !param.point) {
      this.sharing = false;
      this.events.onCrosshair(null);
    }
    if (index === this.hoverIndex) return;
    this.hoverIndex = index;
    this.emitLegend();
  };

  private emitLegend() {
    const n = this.display.length;
    const index = this.hoverIndex !== null && this.hoverIndex >= 0 && this.hoverIndex < n ? this.hoverIndex : n - 1;
    const data: LegendData = {
      candle: this.display[index] ?? null,
      previousClose: this.display[index - 1]?.close ?? null,
      indicators: {},
    };
    for (const a of this.active) {
      data.indicators[a.instance.uid] = a.def.plots
        .filter((p) => a.instance.styles[p.key]?.visible !== false)
        .map((p) => ({
          key: p.key,
          label: p.label,
          color: a.instance.styles[p.key]?.color ?? p.color,
          value: a.output.plots[p.key]?.[index - (a.output.shifts?.[p.key] ?? 0)] ?? Number.NaN,
        }));
    }
    this.events.onLegend(data);
  }

  /** Coalesces expensive redraws during fast streams. */
  private defer(run: () => void, ms: number) {
    if (this.throttle) return;
    this.throttle = setTimeout(() => {
      this.throttle = null;
      run();
    }, ms);
  }

  setDrawingState(state: DrawingState) {
    const aiming = state.tool !== null || state.zooming;
    const changed = aiming !== this.aiming;
    this.aiming = aiming;
    if (changed && this.config.cursor !== 'cross') this.applyCrosshair();
    this.drawings.set(state);
  }

  /** Zooms in or out about the newest side of the view. */
  zoomBy(factor: number) {
    const range = this.chart.timeScale().getVisibleLogicalRange();
    if (!range) return;
    const span = Math.max(5, (range.to - range.from) * factor);
    this.chart.timeScale().setVisibleLogicalRange({ from: range.to - span, to: range.to });
  }
}
