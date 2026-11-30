import type { IChartApi, ISeriesApi, Logical, SeriesType } from 'lightweight-charts';
import { indexToTime, timeToIndex, type Point } from '@/lib/drawings/geometry';
import {
  createDrawing, DRAWING_META, isPosition, moveHandle, toolDefaults,
  type Anchor, type Drawing, type DrawingType, type ToolStyles,
} from '@/lib/drawings/model';
import type { TextBox } from '@/lib/drawings/text';
import type { Candle } from '@/lib/market/types';
import { drawShape, handleCursor, handlePoints, hitFill, hitShape, type Projection } from './drawShapes';
import type { ChartColors } from './theme';

export interface DrawingHost {
  chart(): IChartApi;
  series(): ISeriesApi<SeriesType> | null;
  candles(): Candle[];
  step(): number;
  colors(): ChartColors;
  precision(): number;
  pip(): number;
  cursor(): 'cross' | 'arrow';
  refresh(): void;
  onChange(drawings: Drawing[]): void;
  onSelect(id: string | null): void;
  onToolDone(): void;
  /** A drawing's settings were asked for, by double click or by placing text. */
  onEdit(id: string): void;
}

interface Drag {
  original: Drawing;
  handle: number | null;
  start: Point;
  draft: Drawing | null;
}

/** Pointer interaction and rendering for drawing objects on the price pane. */
export class DrawingLayer {
  private list: Drawing[] = [];
  private selected: string | null = null;
  private tool: DrawingType | null = null;
  private magnet = false;
  private styles: ToolStyles = {};
  private hovered: string | null = null;
  private textBoxes = new Map<string, TextBox | null>();
  private pending: Anchor[] = [];
  private hover: Anchor | null = null;
  private pressed: Point | null = null;
  private drag: Drag | null = null;

  constructor(
    private element: HTMLElement,
    private host: DrawingHost,
  ) {
    element.addEventListener('pointerdown', this.down, true);
    element.addEventListener('pointermove', this.move, true);
    element.addEventListener('pointerleave', this.leave);
    element.addEventListener('dblclick', this.doubleClick, true);
    window.addEventListener('pointerup', this.up);
    window.addEventListener('pointercancel', this.cancel);
  }

  destroy() {
    this.element.removeEventListener('pointerdown', this.down, true);
    this.element.removeEventListener('pointermove', this.move, true);
    this.element.removeEventListener('pointerleave', this.leave);
    this.element.removeEventListener('dblclick', this.doubleClick, true);
    window.removeEventListener('pointerup', this.up);
    window.removeEventListener('pointercancel', this.cancel);
  }

  set(list: Drawing[], selected: string | null, tool: DrawingType | null, magnet: boolean, styles: ToolStyles) {
    if (tool !== this.tool) {
      this.pending = [];
      this.hover = null;
    }
    this.list = list;
    this.selected = selected;
    this.tool = tool;
    this.magnet = magnet;
    this.styles = styles;
    // A selection update can arrive mid-drag; the chart must stay locked.
    this.lockScroll(tool !== null || this.drag !== null);
    this.setCursor();
    this.host.refresh();
  }

  setCursor(shape?: string) {
    this.element.style.cursor = shape ?? (this.tool || this.host.cursor() === 'cross' ? 'crosshair' : 'default');
  }

  paint(ctx: CanvasRenderingContext2D, width: number, height: number) {
    const view = this.projection(width, height);
    if (!view) return;
    const colors = this.host.colors();
    for (const drawing of this.list) {
      if (drawing.hidden) continue;
      const shown = this.drag?.draft?.id === drawing.id ? this.drag.draft : drawing;
      this.textBoxes.set(drawing.id, drawShape(ctx, shown, view, colors, drawing.id === this.selected, drawing.id === this.hovered));
    }
    if (this.tool && this.pending.length && this.hover) {
      const needed = DRAWING_META[this.tool].clicks;
      const points = [...this.pending, this.hover].slice(0, needed);
      const preview =
        points.length === needed || this.tool === 'channel'
          ? createDrawing(this.tool, points, toolDefaults(this.tool, this.styles))
          : null;
      if (preview) drawShape(ctx, preview, view, colors, false);
    }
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

  private anchor(point: Point): Anchor | null {
    const series = this.host.series();
    const candles = this.host.candles();
    const logical = this.host.chart().timeScale().coordinateToLogical(point.x);
    let price = series?.coordinateToPrice(point.y) ?? null;
    if (!series || logical === null || price === null || !candles.length) return null;
    const index = Math.round(logical);
    const bar = candles[index];
    if (this.magnet && bar) {
      let best = 40;
      for (const candidate of [bar.open, bar.high, bar.low, bar.close]) {
        const y = series.priceToCoordinate(candidate);
        if (y !== null && Math.abs(y - point.y) < best) {
          best = Math.abs(y - point.y);
          price = candidate as typeof price;
        }
      }
    }
    return { time: indexToTime(candles, index, this.host.step()), price: price as number };
  }

  private lockScroll(locked: boolean) {
    this.host.chart().applyOptions({ handleScroll: !locked, handleScale: !locked });
  }

  /** The topmost drawing under the pointer, preferring a handle of the selected one. */
  private target(point: Point, pointerType: string): { drawing: Drawing; handle: number | null } | null {
    const view = this.projection();
    if (!view) return null;
    const current = this.list.find((d) => d.id === this.selected && !d.hidden && !d.locked);
    if (current) {
      const radius = pointerType === 'touch' ? 18 : 8;
      // The closest handle wins, as they crowd together on a small shape.
      let handle = -1;
      let best = radius;
      handlePoints(current, view).forEach((h, i) => {
        const distance = Math.hypot(h.x - point.x, h.y - point.y);
        if (distance <= best) [handle, best] = [i, distance];
      });
      if (handle >= 0) return { drawing: current, handle };
    }
    for (let i = this.list.length - 1; i >= 0; i -= 1) {
      const d = this.list[i];
      if (!d.hidden && hitShape(d, view, point, this.textBoxes.get(d.id))) return { drawing: d, handle: null };
    }
    for (let i = this.list.length - 1; i >= 0; i -= 1) {
      const d = this.list[i];
      // A locked zone lets the chart be dragged through it.
      if (!d.hidden && !d.locked && hitFill(d, view, point)) return { drawing: d, handle: null };
    }
    return null;
  }

  private down = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const point = this.locate(event);
    if (!point) return;
    if (this.tool) {
      this.pressed = point;
      this.place(point);
      return;
    }
    const hit = this.target(point, event.pointerType);
    if ((hit?.drawing.id ?? null) !== this.selected) {
      this.selected = hit?.drawing.id ?? null;
      this.host.onSelect(this.selected);
      this.host.refresh();
    }
    if (hit && !hit.drawing.locked) {
      this.drag = { original: hit.drawing, handle: hit.handle, start: point, draft: null };
      this.lockScroll(true);
    }
  };

  private move = (event: PointerEvent) => {
    const point = this.locate(event);
    if (!point) {
      if (!this.drag) this.leave();
      return;
    }
    if (this.tool) {
      this.hover = this.anchor(point);
      if (this.pending.length) this.host.refresh();
      return;
    }
    if (!this.drag) {
      const hit = this.target(point, event.pointerType);
      const id = hit?.drawing.id ?? null;
      this.setCursor(
        !hit || hit.drawing.locked ? undefined
          : hit.handle === null ? 'move' : handleCursor(hit.drawing, hit.handle, this.projection()),
      );
      if (id !== this.hovered) {
        this.hovered = id;
        this.host.refresh();
      }
      return;
    }
    const { original, handle, start } = this.drag;
    // A small dead zone keeps a click or double click from nudging the shape.
    if (!this.drag.draft && Math.hypot(point.x - start.x, point.y - start.y) < 3) return;
    if (handle !== null) {
      const to = this.anchor(point);
      if (to) this.drag.draft = moveHandle(original, handle, to);
    } else {
      this.drag.draft = this.translate(original, point.x - start.x, point.y - start.y);
    }
    this.host.refresh();
  };

  private leave = () => {
    if (this.drag || this.hovered === null) return;
    this.hovered = null;
    this.setCursor();
    this.host.refresh();
  };

  private doubleClick = (event: MouseEvent) => {
    if (this.tool) return;
    const point = this.locate(event);
    const hit = point && this.target(point, 'mouse');
    if (!hit) return;
    event.stopPropagation();
    this.host.onEdit(hit.drawing.id);
  };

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
    if (this.tool) {
      const point = this.locate(event);
      // Press-drag-release places the second point in one gesture.
      if (point && this.pressed && this.pending.length === 1 && Math.hypot(point.x - this.pressed.x, point.y - this.pressed.y) > 12) {
        this.place(point);
      }
      this.pressed = null;
      return;
    }
    if (!this.drag) return;
    const { draft } = this.drag;
    this.drag = null;
    this.lockScroll(false);
    if (draft) {
      this.list = this.list.map((d) => (d.id === draft.id ? draft : d));
      this.host.onChange(this.list);
    }
    this.host.refresh();
  };

  private cancel = () => {
    if (!this.drag) return;
    this.drag = null;
    this.lockScroll(this.tool !== null);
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

  private place(point: Point) {
    const anchor = this.anchor(point);
    if (!anchor || !this.tool) return;
    this.pending.push(anchor);
    this.hover = anchor;
    if (this.pending.length < DRAWING_META[this.tool].clicks) {
      this.host.refresh();
      return;
    }
    const clicks = [...this.pending];
    if (isPosition(this.tool)) {
      const second = this.positionDefaults(this.tool, anchor, point);
      if (second) clicks.push(second);
    }
    const drawing = createDrawing(this.tool, clicks, toolDefaults(this.tool, this.styles));
    this.pending = [];
    this.tool = null;
    this.list = [...this.list, drawing];
    this.selected = drawing.id;
    this.setCursor();
    // Unlock after this event so the placing click does not pan the chart.
    setTimeout(() => this.lockScroll(false), 0);
    this.host.onChange(this.list);
    this.host.onSelect(drawing.id);
    this.host.onToolDone();
    if (drawing.type === 'text') this.host.onEdit(drawing.id);
    this.host.refresh();
  }
}
