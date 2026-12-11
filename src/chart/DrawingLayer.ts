import { uid } from '@/lib/uid';
import type { IChartApi, ISeriesApi, ISeriesPrimitiveAxisView, Logical, SeriesType } from 'lightweight-charts';
import { indexToTime, timeToIndex, type Point } from '@/lib/drawings/geometry';
import {
  appearance, createDrawing, DRAWING_META, isBox, isPosition, MAX_FREE_POINTS, moveHandle, POSITION_WIDTH_HANDLE, toolDefaults,
  type Anchor, type CursorMode, type Drawing, type DrawingType, type ToolStyles,
} from '@/lib/drawings/model';
import type { TextBox } from '@/lib/drawings/text';
import type { Candle } from '@/lib/market/types';
import { drawShape, handlePoints, hitFill, hitShape, type Projection } from './drawShapes';
import { formatPrice } from './format';
import type { ChartColors } from './theme';

/** What a right click or long press was made on. */
export interface ContextRequest {
  clientX: number;
  clientY: number;
  drawingId: string | null;
  price: number;
  time: number;
}

export interface DrawingHost {
  chart(): IChartApi;
  series(): ISeriesApi<SeriesType> | null;
  candles(): Candle[];
  /** False for drawings switched off on this chart's interval. */
  visible(drawing: Drawing): boolean;
  step(): number;
  colors(): ChartColors;
  precision(): number;
  pip(): number;
  cursor(): CursorMode;
  formatTime(time: number): string;
  refresh(): void;
  onChange(drawings: Drawing[]): void;
  onSelect(id: string | null): void;
  /** Ctrl + click gathered several drawings; the last is the main one. */
  onSelectMany(ids: string[]): void;
  onToolDone(): void;
  /** A drawing's settings were asked for, by double click or by placing text. */
  onEdit(id: string): void;
  onContextMenu(request: ContextRequest): void;
  /** A time range was dragged out with the zoom tool. */
  onZoomDone(): void;
  /** Something else is dragging on the chart, so it must stay still. */
  held(): boolean;
  /** Whether an alert line is at a position, which a zone behind it must yield to. */
  claimed(x: number, y: number, pointerType: string): boolean;
}

export interface DrawingState {
  drawings: Drawing[];
  selected: string | null;
  /** Further drawings chosen with Ctrl + click. */
  also: string[];
  tool: DrawingType | null;
  magnet: boolean;
  styles: ToolStyles;
  /** Keep the tool selected after it places a drawing. */
  stay: boolean;
  /** No drawing can be moved or erased. */
  locked: boolean;
  /** The next drag picks a time range to zoom into. */
  zooming: boolean;
  /** The "hide all drawings" switch. */
  hideAll: boolean;
}

interface Drag {
  original: Drawing;
  handle: number | null;
  start: Point;
  draft: Drawing | null;
  /** Ctrl + drag: the dragged drawing is a copy, added only once it has moved. */
  cloning?: boolean;
  /** Moving a group: the others' starting shapes, and where they are now. */
  others?: Drawing[];
  drafts?: Drawing[];
  /** A plain click on a member of a group chooses it alone, unless the press turns into a drag. */
  collapse?: string;
}

/** A measurement that is shown until the next click and never saved. */
interface Ruler {
  from: Anchor;
  to: Anchor;
  pressed: Point;
  done: boolean;
}

const LONG_PRESS = 550;
const ERASER = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 28 28" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"><path d="M11.5 22L5 15.5 16.5 4l7.5 7.5L13.5 22z"/></svg>',
)}") 6 18, pointer`;

const IDLE: DrawingState = {
  drawings: [], selected: null, also: [], tool: null, magnet: false, styles: {}, stay: false, locked: false, zooming: false, hideAll: false,
};

/** Pointer interaction and rendering for drawing objects on the price pane. */
export class DrawingLayer {
  private state: DrawingState = IDLE;
  private hovered: string | null = null;
  /** The handle of the selected drawing under the pointer, if any. */
  private hoveredHandle: number | null = null;
  private textBoxes = new Map<string, TextBox | null>();
  private pending: Anchor[] = [];
  private hover: Anchor | null = null;
  /** Ctrl (or Cmd) is down: flips the magnet for the point being placed or moved. */
  private ctrl = false;
  private pressed: Point | null = null;
  private drag: Drag | null = null;
  /** Points of the brush stroke being drawn, and where the last one was on screen. */
  private brush: { points: Anchor[]; last: Point } | null = null;
  private ruler: Ruler | null = null;
  private zoom: { from: number; to: number } | null = null;
  private erasing = false;
  private press: { timer: ReturnType<typeof setTimeout>; at: Point } | null = null;
  /** Where the chart itself was pressed, and whether it is being dragged. */
  private panFrom: Point | null = null;
  private panning = false;
  private longPressed = 0;
  private prices: ISeriesPrimitiveAxisView[] = [];
  private times: ISeriesPrimitiveAxisView[] = [];

  constructor(
    private element: HTMLElement,
    private host: DrawingHost,
  ) {
    element.addEventListener('pointerdown', this.down, true);
    element.addEventListener('pointermove', this.move, true);
    element.addEventListener('pointerleave', this.leave);
    element.addEventListener('dblclick', this.doubleClick, true);
    element.addEventListener('contextmenu', this.context);
    window.addEventListener('pointerup', this.up);
    window.addEventListener('pointercancel', this.cancel);
  }

  destroy() {
    this.endPress();
    this.element.removeEventListener('pointerdown', this.down, true);
    this.element.removeEventListener('pointermove', this.move, true);
    this.element.removeEventListener('pointerleave', this.leave);
    this.element.removeEventListener('dblclick', this.doubleClick, true);
    this.element.removeEventListener('contextmenu', this.context);
    window.removeEventListener('pointerup', this.up);
    window.removeEventListener('pointercancel', this.cancel);
  }

  set(next: DrawingState) {
    if (next.tool !== this.state.tool || next.zooming !== this.state.zooming) {
      this.pending = [];
      this.hover = null;
      this.brush = null;
      this.ruler = null;
      this.zoom = null;
    }
    this.state = { ...next };
    this.buildLabels();
    // A selection update can arrive mid-drag; the chart must stay locked.
    this.lockScroll(this.busy || this.host.held());
    if (!this.host.held()) this.setCursor();
    this.host.refresh();
  }

  /** True while a tool is picked or a drawing is being hovered or dragged. */
  get engaged() {
    return this.busy || this.hovered !== null;
  }

  private get busy() {
    return this.state.tool !== null || this.state.zooming || this.drag !== null || this.erasing ||
      (this.ruler !== null && !this.ruler.done);
  }

  /** Price scale labels of horizontal lines and of the selected drawing. */
  priceLabels = () => this.prices;
  timeLabels = () => this.times;

  /** Ends a path that is being placed. */
  finish() {
    if (this.state.tool && DRAWING_META[this.state.tool].mode === 'path' && this.pending.length >= 2) {
      this.create(this.pending);
    }
  }

  /** Stops or allows panning while another layer drags something. */
  holdChart(held: boolean) {
    this.lockScroll(held || this.busy);
    if (!held) this.setCursor();
  }

  /**
   * The pointer says what a click or drag would do: a resize arrow over a handle,
   * a four-way arrow over a drawing that can be moved, a closed hand only while the
   * chart itself is dragged, the crosshair while placing, and otherwise the chosen pointer.
   */
  setCursor() {
    this.element.style.cursor = this.cursorNow();
  }

  private cursorNow(): string {
    const { tool, zooming, locked, drawings } = this.state;
    const pointer = this.host.cursor();
    if (this.drag) return this.drag.handle === null ? 'move' : this.handleCursor(this.drag.original, this.drag.handle);
    if (this.panning) return 'grabbing';
    if (tool || zooming) return 'crosshair';
    if (pointer === 'eraser') return ERASER;
    if (this.hovered !== null) {
      const over = drawings.find((d) => d.id === this.hovered);
      if (over) {
        // A locked drawing can still be clicked, to select it.
        if (over.locked || locked) return 'pointer';
        return this.hoveredHandle === null ? 'move' : this.handleCursor(over, this.hoveredHandle);
      }
    }
    return pointer === 'cross' ? 'crosshair' : 'default';
  }

  /** The arrow that matches the way a handle resizes its drawing. */
  private handleCursor(drawing: Drawing, handle: number): string {
    if (DRAWING_META[drawing.type].mode === 'free') return 'move';
    if (isBox(drawing.type)) {
      if (handle > 5) return 'ew-resize';
      if (handle > 3) return 'ns-resize';
      // A corner leans with the diagonal it sits on.
      const view = this.projection();
      const corner = view && handlePoints(drawing, view)[handle];
      const [a, b] = drawing.points.map((point) => view?.toPoint(point));
      if (!corner || !a || !b) return 'nwse-resize';
      const dx = Math.sign(corner.x - (a.x + b.x) / 2);
      const dy = Math.sign(corner.y - (a.y + b.y) / 2);
      return dx * dy >= 0 ? 'nwse-resize' : 'nesw-resize';
    }
    if (isPosition(drawing.type)) {
      if (handle === POSITION_WIDTH_HANDLE) return 'ew-resize';
      return handle === 0 ? 'move' : 'ns-resize';
    }
    if (drawing.type === 'hline') return 'ns-resize';
    if (drawing.type === 'vline') return 'ew-resize';
    return 'move';
  }

  paint(ctx: CanvasRenderingContext2D, width: number, height: number) {
    const view = this.projection(width, height);
    if (!view) return;
    const colors = this.host.colors();
    const { drawings, selected, tool, styles } = this.state;
    const also = new Set(this.state.also);
    for (const drawing of drawings) {
      if (!this.shown(drawing)) continue;
      const shown = this.drag?.draft?.id === drawing.id ? this.drag.draft : this.drag?.drafts?.find((d) => d.id === drawing.id) ?? drawing;
      this.textBoxes.set(drawing.id, drawShape(ctx, shown, view, colors, drawing.id === selected || also.has(drawing.id), drawing.id === this.hovered));
    }
    if (this.drag?.cloning && this.drag.draft) {
      drawShape(ctx, this.drag.draft, view, colors, true);
    }
    if (tool && this.brush && this.brush.points.length > 1) {
      drawShape(ctx, createDrawing(tool, this.brush.points, toolDefaults(tool, styles)), view, colors, false);
    } else if (tool && this.pending.length && this.hover && DRAWING_META[tool].clicks > 1) {
      const points = [...this.pending, this.hover];
      drawShape(ctx, createDrawing(tool, points, toolDefaults(tool, styles)), view, colors, false);
    }
    if (this.ruler) {
      drawShape(ctx, createDrawing('measure', [this.ruler.from, this.ruler.to]), view, colors, false);
    }
    if (this.zoom) {
      const left = Math.min(this.zoom.from, this.zoom.to);
      const span = Math.abs(this.zoom.to - this.zoom.from);
      ctx.save();
      ctx.fillStyle = 'rgb(76 141 255 / 0.14)';
      ctx.strokeStyle = '#4c8dff';
      ctx.setLineDash([4, 3]);
      ctx.fillRect(left, 0, span, view.height);
      ctx.strokeRect(left, -1, span, view.height + 2);
      ctx.restore();
    }
  }

  /**
   * Only the vertical lines, for the panes under the price pane: they share the time
   * axis, so a line drawn on the chart runs through the indicators as well.
   */
  paintVerticalLines(ctx: CanvasRenderingContext2D, width: number, height: number) {
    const view = this.projection(width, height);
    if (!view) return;
    const colors = this.host.colors();
    const { drawings, selected } = this.state;
    const also = new Set(this.state.also);
    for (const drawing of drawings) {
      if (drawing.type !== 'vline' || !this.shown(drawing)) continue;
      const shown = this.drag?.draft?.id === drawing.id ? this.drag.draft : drawing;
      drawShape(ctx, shown, view, colors, drawing.id === selected || also.has(drawing.id), false);
    }
  }

  private shown(drawing: Drawing) {
    return !drawing.hidden && !this.state.hideAll && this.host.visible(drawing);
  }

  /** Redoes the scale labels after the interval or chart type changes. */
  relabel() {
    this.buildLabels();
  }

  /** The drawing moved by whole bars and by screen pixels, as the arrow keys do. */
  nudged(drawing: Drawing, bars: number, pixels: number): Drawing | null {
    const scale = this.host.chart().timeScale();
    const zero = scale.logicalToCoordinate(0 as Logical) ?? 0;
    const spacing = (scale.logicalToCoordinate(1 as Logical) ?? zero + 1) - zero;
    return this.shown(drawing) ? this.translate(drawing, bars * spacing, pixels) : null;
  }

  private buildLabels() {
    const prices: ISeriesPrimitiveAxisView[] = [];
    const times: ISeriesPrimitiveAxisView[] = [];
    for (const drawing of this.state.drawings) {
      if (!this.shown(drawing)) continue;
      const { id, type } = drawing;
      const selected = id === this.state.selected;
      const flat = type === 'hline' || type === 'hray' || type === 'cross';
      const upright = type === 'vline' || type === 'cross';
      if (flat) prices.push(this.priceLabel(id, 0));
      if (upright) times.push(this.timeLabel(id, 0));
      // A stroke has too many points to label.
      if (!selected || DRAWING_META[type].mode) continue;
      drawing.points.forEach((point, i) => {
        const before = drawing.points.slice(0, i);
        if (!flat && type !== 'vline' && !before.some((p) => p.price === point.price)) prices.push(this.priceLabel(id, i));
        if (!upright && type !== 'hline' && !before.some((p) => p.time === point.time)) times.push(this.timeLabel(id, i));
      });
    }
    this.prices = prices;
    this.times = times;
  }

  /** The drawing as shown right now, following a drag. */
  private current(id: string): Drawing | undefined {
    return this.drag?.draft?.id === id ? this.drag.draft : this.state.drawings.find((d) => d.id === id);
  }

  private labelColor(id: string, index: number): string {
    const drawing = this.current(id);
    if (!drawing) return this.host.colors().accent;
    if (!isPosition(drawing.type)) return drawing.style.color;
    const { targetColor, stopColor } = appearance(drawing).options;
    return (index === 1 ? stopColor : index === 2 ? targetColor : undefined) ?? '#5b6270';
  }

  private priceLabel(id: string, index: number): ISeriesPrimitiveAxisView {
    const y = () => {
      const point = this.current(id)?.points[index];
      return point ? (this.host.series()?.priceToCoordinate(point.price) ?? null) : null;
    };
    return {
      coordinate: () => y() ?? -100,
      text: () => formatPrice(this.current(id)?.points[index]?.price ?? NaN, this.host.precision()),
      textColor: () => '#ffffff',
      backColor: () => this.labelColor(id, index),
      visible: () => y() !== null,
    };
  }

  private timeLabel(id: string, index: number): ISeriesPrimitiveAxisView {
    const x = () => {
      const point = this.current(id)?.points[index];
      const view = point && this.projection();
      return point && view ? view.toPoint(point).x : null;
    };
    return {
      coordinate: () => x() ?? -100,
      text: () => {
        const time = this.current(id)?.points[index]?.time;
        return time === undefined ? '' : this.host.formatTime(time);
      },
      textColor: () => '#ffffff',
      backColor: () => this.labelColor(id, index),
      visible: () => {
        const at = x();
        return at !== null && at >= 0 && at <= this.host.chart().timeScale().width();
      },
    };
  }

  private projection(width?: number, height?: number): Projection | null {
    const chart = this.host.chart();
    const series = this.host.series();
    const candles = this.host.candles();
    if (!series || !candles.length) return null;
    const scale = chart.timeScale();
    const step = this.host.step();
    const x = (index: number) => {
      // The library only converts whole indices, so interpolate between them.
      const base = Math.floor(index);
      const a = scale.logicalToCoordinate(base as Logical) ?? 0;
      const b = scale.logicalToCoordinate((base + 1) as Logical) ?? a;
      return a + (b - a) * (index - base);
    };
    return {
      width: width ?? scale.width(),
      height: height ?? chart.paneSize(0).height,
      precision: this.host.precision(),
      pip: this.host.pip(),
      candles,
      toPoint: (a) => ({ x: x(timeToIndex(candles, a.time, step)), y: series.priceToCoordinate(a.price) ?? 0 }),
      toY: (price) => series.priceToCoordinate(price) ?? 0,
      bars: (from, to) => Math.round(timeToIndex(candles, to, step) - timeToIndex(candles, from, step)),
    };
  }

  private locate(event: MouseEvent): Point | null {
    const rect = this.element.getBoundingClientRect();
    const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    const chart = this.host.chart();
    const inside = point.x >= 0 && point.y >= 0 && point.x <= chart.timeScale().width() && point.y <= chart.paneSize(0).height;
    return inside ? point : null;
  }

  /**
   * The time and price under a screen position. Clicks snap to a bar (and to its
   * prices with the magnet); a brush stroke keeps the exact position.
   */
  private anchor(point: Point, exact = false): Anchor | null {
    const series = this.host.series();
    const candles = this.host.candles();
    const scale = this.host.chart().timeScale();
    const logical = scale.coordinateToLogical(point.x);
    let price = series?.coordinateToPrice(point.y) ?? null;
    if (!series || logical === null || price === null || !candles.length) return null;
    let index = Math.round(logical);
    if (exact) {
      // The library reports whole bars, so the fraction is measured from this one.
      const here = scale.logicalToCoordinate(index as Logical);
      const next = scale.logicalToCoordinate((index + 1) as Logical);
      if (here !== null && next !== null && next !== here) index += (point.x - here) / (next - here);
    } else {
      const bar = candles[index];
      if (this.state.magnet !== this.ctrl && bar) {
        let best = 40;
        for (const candidate of [bar.open, bar.high, bar.low, bar.close]) {
          const y = series.priceToCoordinate(candidate);
          if (y !== null && Math.abs(y - point.y) < best) {
            best = Math.abs(y - point.y);
            price = candidate as typeof price;
          }
        }
      }
    }
    return { time: indexToTime(candles, index, this.host.step()), price: price as number };
  }

  /**
   * While a tool is in use the chart body must not pan, because a drag draws. The scales
   * stay usable, as in other charting tools: the wheel, pinch and dragging the price or time
   * axis still zoom. Only a gesture under way (moving a drawing, rubbing out, measuring) holds everything.
   */
  private lockScroll(locked: boolean) {
    const gesture = this.drag !== null || this.erasing || (this.ruler !== null && !this.ruler.done) || this.host.held();
    this.host.chart().applyOptions(locked
      ? {
        handleScroll: { mouseWheel: true, pressedMouseMove: false, horzTouchDrag: false, vertTouchDrag: false },
        handleScale: { mouseWheel: !gesture, pinch: !gesture, axisPressedMouseMove: gesture ? false : { time: true, price: true }, axisDoubleClickReset: !gesture },
      }
      : { handleScroll: true, handleScale: true });
  }

  /** The topmost drawing under the pointer, preferring a handle of the selected one. */
  private target(point: Point, pointerType: string): { drawing: Drawing; handle: number | null } | null {
    const view = this.projection();
    if (!view) return null;
    const { drawings, selected, locked } = this.state;
    const current = drawings.find((d) => d.id === selected && this.shown(d) && !d.locked);
    if (current && !locked) {
      const radius = pointerType === 'touch' ? 18 : 8;
      // The closest handle wins, as they crowd together on a small shape.
      let handle = -1;
      let best = radius;
      handlePoints(current, view).forEach((h, i) => {
        const distance = Math.hypot(h.x - point.x, h.y - point.y);
        if (distance <= best) [handle, best] = [i, distance];
      });
      if (handle >= 0) {
        // The ends of a stroke move the whole of it.
        return { drawing: current, handle: DRAWING_META[current.type].mode === 'free' ? null : handle };
      }
    }
    for (let i = drawings.length - 1; i >= 0; i -= 1) {
      const d = drawings[i];
      if (this.shown(d) && hitShape(d, view, point, this.textBoxes.get(d.id))) return { drawing: d, handle: null };
    }
    for (let i = drawings.length - 1; i >= 0; i -= 1) {
      const d = drawings[i];
      // A locked zone lets the chart be dragged through it.
      if (this.shown(d) && !d.locked && !locked && hitFill(d, view, point) && !this.host.claimed(point.x, point.y, pointerType)) {
        return { drawing: d, handle: null };
      }
    }
    return null;
  }

  private select(id: string | null) {
    if (id === this.state.selected && !this.state.also.length) return;
    this.state.selected = id;
    this.state.also = [];
    this.buildLabels();
    this.host.onSelect(id);
    this.host.refresh();
  }

  /** Ctrl + click: adds a drawing to the chosen ones, or takes it out. */
  private toggleInGroup(id: string) {
    const group = [...this.state.also, ...(this.state.selected ? [this.state.selected] : [])];
    const next = group.includes(id) ? group.filter((g) => g !== id) : [...group, id];
    this.state.selected = next.at(-1) ?? null;
    this.state.also = next.slice(0, -1);
    this.buildLabels();
    this.host.onSelectMany(next);
    this.host.refresh();
  }

  private down = (event: PointerEvent) => {
    if (event.button !== 0) return;
    this.ctrl = event.ctrlKey || event.metaKey;
    const point = this.locate(event);
    if (!point) return;
    const { tool, zooming } = this.state;
    if (zooming) {
      this.zoom = { from: point.x, to: point.x };
      return;
    }
    if (tool) {
      const mode = DRAWING_META[tool].mode;
      this.pressed = point;
      if (mode === 'free') {
        const anchor = this.anchor(point, true);
        if (anchor) this.brush = { points: [anchor], last: point };
      } else if (mode === 'path') this.extendPath(point);
      else this.place(point, event.shiftKey);
      return;
    }
    if (this.ruler) {
      // The second click fixes the far end; the one after clears the measurement.
      if (this.ruler.done) this.ruler = null;
      else this.ruler.done = true;
      this.lockScroll(false);
      this.host.refresh();
      return;
    }
    // Shift + click measures, but over a drawing Shift + drag moves it along one axis.
    if (event.shiftKey && !this.target(point, event.pointerType)) {
      const from = this.anchor(point);
      if (!from) return;
      this.select(null);
      this.ruler = { from, to: from, pressed: point, done: false };
      this.lockScroll(true);
      this.host.refresh();
      return;
    }
    if (this.host.cursor() === 'eraser') {
      this.erasing = true;
      this.lockScroll(true);
      this.erase(point, event.pointerType);
      return;
    }
    const hit = this.target(point, event.pointerType);
    if (hit && this.ctrl && hit.handle === null && !this.state.locked) {
      // Ctrl + click picks or drops it from the group; Ctrl + drag leaves it and drags a copy.
      // Ctrl + drag leaves the drawing where it is and carries a copy of it away.
      const copy: Drawing = { ...hit.drawing, id: uid(), style: { ...hit.drawing.style }, points: hit.drawing.points.map((p) => ({ ...p })) };
      this.drag = { original: copy, handle: null, start: point, draft: null, cloning: true, collapse: hit.drawing.id };
      this.lockScroll(true);
      this.setCursor();
      return;
    }
    const inGroup = hit !== null && this.state.also.length > 0 && hit.handle === null &&
      (hit.drawing.id === this.state.selected || this.state.also.includes(hit.drawing.id));
    if (!inGroup) this.select(hit?.drawing.id ?? null);
    if (hit && !hit.drawing.locked && !this.state.locked) {
      const others = inGroup
        ? this.state.drawings.filter((d) => d.id !== hit.drawing.id && !d.locked && (d.id === this.state.selected || this.state.also.includes(d.id)))
        : undefined;
      this.drag = { original: hit.drawing, handle: hit.handle, start: point, draft: null, others, collapse: inGroup ? hit.drawing.id : undefined };
      this.lockScroll(true);
      this.setCursor();
    } else this.panFrom = point;
    if (event.pointerType === 'touch') this.startPress(event, point);
  };

  private move = (event: PointerEvent) => {
    this.ctrl = event.ctrlKey || event.metaKey;
    const point = this.locate(event);
    if (this.press && (!point || Math.hypot(point.x - this.press.at.x, point.y - this.press.at.y) > 8)) this.endPress();
    if (!point) {
      if (!this.drag) this.leave();
      return;
    }
    if (this.zoom) {
      this.zoom.to = point.x;
      this.host.refresh();
      return;
    }
    if (this.state.tool) {
      if (this.brush) {
        if (Math.hypot(point.x - this.brush.last.x, point.y - this.brush.last.y) < 3) return;
        const anchor = this.anchor(point, true);
        if (anchor) {
          this.brush.points.push(anchor);
          this.brush.last = point;
          this.host.refresh();
        }
        return;
      }
      this.hover = this.aim(point, event.shiftKey);
      if (this.pending.length) this.host.refresh();
      return;
    }
    if (this.ruler && !this.ruler.done) {
      const to = this.anchor(point);
      if (to) this.ruler.to = to;
      this.host.refresh();
      return;
    }
    if (this.host.cursor() === 'eraser' && !this.state.zooming) {
      this.hovered = null;
      this.hoveredHandle = null;
      this.setCursor();
      if (this.erasing) this.erase(point, event.pointerType);
      return;
    }
    if (!this.drag) {
      if (this.panFrom && event.buttons & 1) {
        this.panning ||= Math.hypot(point.x - this.panFrom.x, point.y - this.panFrom.y) > 3;
        if (this.panning) return this.setCursor();
      }
      const hit = this.target(point, event.pointerType);
      const id = hit?.drawing.id ?? null;
      const changed = id !== this.hovered;
      this.hovered = id;
      this.hoveredHandle = hit?.handle ?? null;
      this.setCursor();
      if (changed) this.host.refresh();
      return;
    }
    this.setCursor();
    const { original, handle, start } = this.drag;
    // A small dead zone keeps a click or double click from nudging the shape.
    if (!this.drag.draft && Math.hypot(point.x - start.x, point.y - start.y) < 3) return;
    if (handle !== null) {
      const to = this.anchor(point);
      if (to) this.drag.draft = moveHandle(original, handle, to);
    } else {
      let dx = point.x - start.x;
      let dy = point.y - start.y;
      // Shift keeps the move along one axis: across the chart or straight up and down.
      if (event.shiftKey) {
        if (Math.abs(dx) >= Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      this.drag.draft = this.translate(original, dx, dy);
      if (this.drag.others) this.drag.drafts = this.drag.others.flatMap((d) => this.translate(d, dx, dy) ?? []);
    }
    this.host.refresh();
  };

  private leave = () => {
    if (this.drag || this.hovered === null) return;
    this.hovered = null;
    this.hoveredHandle = null;
    this.setCursor();
    this.host.refresh();
  };

  private doubleClick = (event: MouseEvent) => {
    if (this.state.tool || this.host.cursor() === 'eraser') return;
    const point = this.locate(event);
    const hit = point && this.target(point, 'mouse');
    if (!hit) return;
    event.stopPropagation();
    this.host.onEdit(hit.drawing.id);
  };

  private context = (event: MouseEvent) => {
    const point = this.locate(event);
    if (!point) return;
    event.preventDefault();
    // A long press already opened the menu; the browser's own event follows it.
    if (Date.now() - this.longPressed < 900) return;
    if (this.state.tool) {
      // Right click ends a path, and otherwise puts the tool away.
      if (this.pending.length >= 2 && DRAWING_META[this.state.tool].mode === 'path') this.finish();
      else this.host.onToolDone();
      return;
    }
    this.open(event.clientX, event.clientY, point);
  };

  private open(clientX: number, clientY: number, point: Point) {
    const anchor = this.anchor(point);
    if (!anchor) return;
    const hit = this.target(point, 'mouse');
    if (hit) this.select(hit.drawing.id);
    const factor = 10 ** this.host.precision();
    this.host.onContextMenu({
      clientX, clientY,
      drawingId: hit?.drawing.id ?? null,
      price: Math.round(anchor.price * factor) / factor,
      time: anchor.time,
    });
  }

  private startPress(event: PointerEvent, at: Point) {
    this.endPress();
    const { clientX, clientY } = event;
    this.press = {
      at,
      timer: setTimeout(() => {
        this.press = null;
        this.longPressed = Date.now();
        this.drag = null;
        this.lockScroll(false);
        this.open(clientX, clientY, at);
      }, LONG_PRESS),
    };
  }

  private endPress() {
    if (this.press) clearTimeout(this.press.timer);
    this.press = null;
  }

  private erase(point: Point, pointerType: string) {
    const hit = this.target(point, pointerType);
    if (!hit || hit.drawing.locked || this.state.locked) return;
    this.state.drawings = this.state.drawings.filter((d) => d.id !== hit.drawing.id);
    this.buildLabels();
    this.host.onChange(this.state.drawings);
    this.host.refresh();
  }

  /** Moves in screen space so the shape is preserved on log and percent scales. */
  private translate(drawing: Drawing, dx: number, dy: number): Drawing | null {
    const view = this.projection();
    const series = this.host.series();
    const candles = this.host.candles();
    const scale = this.host.chart().timeScale();
    if (!view || !series) return null;
    const zero = scale.logicalToCoordinate(0 as Logical) ?? 0;
    const spacing = (scale.logicalToCoordinate(1 as Logical) ?? zero + 1) - zero;
    const bars = Math.round(dx / (spacing || 1));
    const step = this.host.step();
    const points = drawing.points.map((p) => {
      const price = series.coordinateToPrice(view.toY(p.price) + dy);
      const time = bars ? indexToTime(candles, timeToIndex(candles, p.time, step) + bars, step) : p.time;
      return { time, price: price === null ? p.price : (price as number) };
    });
    return { ...drawing, points };
  }

  private up = (event: PointerEvent) => {
    this.endPress();
    this.panFrom = null;
    if (this.panning) {
      this.panning = false;
      this.setCursor();
    }
    if (this.zoom) {
      const { from, to } = this.zoom;
      this.zoom = null;
      const scale = this.host.chart().timeScale();
      const a = scale.coordinateToLogical(Math.min(from, to));
      const b = scale.coordinateToLogical(Math.max(from, to));
      if (Math.abs(to - from) > 8 && a !== null && b !== null && b - a >= 2) {
        scale.setVisibleLogicalRange({ from: a, to: b });
        this.state.zooming = false;
        this.lockScroll(false);
        this.host.onZoomDone();
      }
      this.host.refresh();
      return;
    }
    if (this.erasing) {
      this.erasing = false;
      this.lockScroll(false);
      return;
    }
    const point = this.locate(event);
    const dragged = point && this.pressed && Math.hypot(point.x - this.pressed.x, point.y - this.pressed.y) > 12;
    if (this.state.tool) {
      if (this.brush) {
        const { points } = this.brush;
        this.brush = null;
        if (points.length > 1) this.create(thin(points));
        else this.host.refresh();
      } else if (point && dragged && this.pending.length === 1 && !DRAWING_META[this.state.tool].mode) {
        // Press-drag-release places the second point in one gesture.
        this.place(point);
      }
      this.pressed = null;
      return;
    }
    if (this.ruler && !this.ruler.done) {
      const { pressed } = this.ruler;
      if (point && Math.hypot(point.x - pressed.x, point.y - pressed.y) > 12) {
        this.ruler.done = true;
        this.lockScroll(false);
      }
      return;
    }
    if (!this.drag) return;
    const { draft, cloning, drafts, collapse } = this.drag;
    this.drag = null;
    this.lockScroll(false);
    this.setCursor();
    if (!draft && collapse) {
      // No movement: a click. With Ctrl it joins or leaves the group, otherwise it is chosen alone.
      if (cloning) this.toggleInGroup(collapse);
      else this.select(collapse);
    } else if (draft && !cloning && drafts?.length) {
      const moved = new Map([draft, ...drafts].map((d) => [d.id, d]));
      this.state.drawings = this.state.drawings.map((d) => moved.get(d.id) ?? d);
      this.buildLabels();
      this.host.onChange(this.state.drawings);
    } else if (draft && cloning) {
      this.state.drawings = [...this.state.drawings, draft];
      this.select(draft.id);
      this.buildLabels();
      this.host.onChange(this.state.drawings);
    } else if (draft) {
      this.state.drawings = this.state.drawings.map((d) => (d.id === draft.id ? draft : d));
      this.buildLabels();
      this.host.onChange(this.state.drawings);
    }
    this.host.refresh();
  };

  private cancel = () => {
    this.endPress();
    this.erasing = false;
    this.zoom = null;
    this.brush = null;
    this.drag = null;
    this.panFrom = null;
    this.panning = false;
    this.lockScroll(this.busy);
    this.setCursor();
    this.host.refresh();
  };

  /** A position is placed with one click: a default stop and width from the current zoom. */
  private positionDefaults(type: 'long' | 'short', entry: Anchor, point: Point): Anchor | null {
    const series = this.host.series();
    const scale = this.host.chart().timeScale();
    const range = scale.getVisibleLogicalRange();
    if (!series || !range) return null;
    const height = this.host.chart().paneSize(0).height;
    const offset = Math.max(24, height * 0.09) * (type === 'long' ? 1 : -1);
    const stop = series.coordinateToPrice(point.y + offset);
    if (stop === null) return null;
    const spacing = scale.width() / Math.max(1, range.to - range.from);
    const bars = Math.max(5, Math.round(Math.min(220, scale.width() * 0.3) / spacing));
    const candles = this.host.candles();
    const step = this.host.step();
    const end = indexToTime(candles, Math.round(timeToIndex(candles, entry.time, step)) + bars, step);
    return { time: end, price: stop as number };
  }

  /** Adds a corner to a path; clicking the last corner again ends it. */
  private extendPath(point: Point) {
    const view = this.projection();
    const last = this.pending[this.pending.length - 1];
    if (view && last) {
      const at = view.toPoint(last);
      if (Math.hypot(at.x - point.x, at.y - point.y) <= 8) return this.finish();
    }
    const anchor = this.anchor(point);
    if (!anchor) return;
    this.pending.push(anchor);
    this.hover = anchor;
    if (this.pending.length >= MAX_FREE_POINTS) this.finish();
    this.host.refresh();
  }

  /**
   * Where the next point of a drawing goes. Holding Shift locks the line to the nearest
   * multiple of 45 degrees from the previous point: exactly horizontal, vertical or diagonal.
   */
  private aim(point: Point, shift: boolean): Anchor | null {
    const anchor = this.anchor(point);
    const from = this.pending.at(-1);
    const view = shift && from && anchor ? this.projection() : null;
    if (!view || !from || !anchor) return anchor;
    const origin = view.toPoint(from);
    const dx = point.x - origin.x;
    const dy = point.y - origin.y;
    if (!dx && !dy) return anchor;
    const { tool } = this.state;
    if (tool === 'rect' || tool === 'ellipse') {
      // A square (or a circle, for the ellipse): the same distance across and down.
      const side = Math.max(Math.abs(dx), Math.abs(dy));
      return this.anchor({ x: origin.x + Math.sign(dx || 1) * side, y: origin.y + Math.sign(dy || 1) * side }) ?? anchor;
    }
    const step = Math.PI / 4;
    const angle = Math.round(Math.atan2(dy, dx) / step) * step;
    const flat = Math.abs(Math.sin(angle)) < 1e-9;
    const upright = Math.abs(Math.cos(angle)) < 1e-9;
    if (flat) return { time: anchor.time, price: from.price };
    if (upright) return { time: from.time, price: anchor.price };
    // A diagonal: keep the distance along the line, drop the point onto it.
    const length = Math.hypot(dx, dy) * Math.cos(Math.atan2(dy, dx) - angle);
    return this.anchor({ x: origin.x + length * Math.cos(angle), y: origin.y + length * Math.sin(angle) }) ?? anchor;
  }

  private place(point: Point, shift = false) {
    const anchor = this.aim(point, shift);
    const { tool } = this.state;
    if (!anchor || !tool) return;
    this.pending.push(anchor);
    this.hover = anchor;
    if (this.pending.length < DRAWING_META[tool].clicks) {
      this.host.refresh();
      return;
    }
    const clicks = [...this.pending];
    if (isPosition(tool)) {
      const second = this.positionDefaults(tool, anchor, point);
      if (second) clicks.push(second);
    }
    this.create(clicks);
  }

  /** Saves a finished drawing and, unless the tool is kept, selects it. */
  private create(points: Anchor[]) {
    const { tool, styles, stay } = this.state;
    if (!tool) return;
    const drawing = createDrawing(tool, points, toolDefaults(tool, styles));
    this.pending = [];
    this.hover = null;
    this.state.drawings = [...this.state.drawings, drawing];
    this.host.onChange(this.state.drawings);
    if (!stay) {
      this.state.tool = null;
      this.state.selected = drawing.id;
      this.setCursor();
      // Unlock after this event so the placing click does not pan the chart.
      setTimeout(() => this.lockScroll(this.busy), 0);
      this.host.onSelect(drawing.id);
      this.host.onToolDone();
    }
    this.buildLabels();
    if (drawing.type === 'text' || drawing.type === 'callout') this.host.onEdit(drawing.id);
    this.host.refresh();
  }
}

/** Evenly drops samples from a very long stroke, keeping both of its ends. */
function thin(points: Anchor[]): Anchor[] {
  if (points.length <= MAX_FREE_POINTS) return points;
  const step = (points.length - 1) / (MAX_FREE_POINTS - 1);
  return Array.from({ length: MAX_FREE_POINTS }, (_, i) => points[Math.round(i * step)]);
}
