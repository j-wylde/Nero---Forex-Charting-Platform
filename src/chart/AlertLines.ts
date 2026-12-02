import { LineStyle, type IChartApi, type IPriceLine, type ISeriesApi, type SeriesType } from 'lightweight-charts';

/** A price alert shown on the chart. */
export interface AlertMark {
  id: string;
  price: number;
}

/** Where each alert line currently sits, for the labels drawn over the chart. */
export interface AlertPlacement {
  marks: Array<AlertMark & { y: number }>;
  /** Width of the right price scale and height of the price pane, in pixels. */
  axisWidth: number;
  height: number;
  /** The alert being dragged, if any. */
  dragging: string | null;
}

export interface AlertHost {
  chart(): IChartApi;
  series(): ISeriesApi<SeriesType> | null;
  precision(): number;
  color(): string;
  /** False while a drawing tool or a drawing is using the pointer. */
  free(): boolean;
  /** Restores or blocks panning and zooming around a drag. */
  hold(held: boolean): void;
  /** A line was dragged to a new price. */
  onMove(id: string, price: number): void;
  onEdit(id: string): void;
}

interface Drag {
  id: string;
  pointerId: number;
  /** Pixels between the pointer and the line when it was picked up. */
  offset: number;
  startY: number;
  price: number | null;
}

/** Pixels around a line that pick it up. */
const REACH = { mouse: 5, touch: 14 };
/** Movement below this is a click, not a drag. */
const SLOP = 3;

/** Dashed price lines for alerts, which can be dragged to a new price. */
export class AlertLines {
  private marks: AlertMark[] = [];
  private lines = new Map<string, IPriceLine>();
  private drag: Drag | null = null;
  private listeners = new Set<(placement: AlertPlacement) => void>();
  private reported = '';

  constructor(
    private element: HTMLElement,
    private host: AlertHost,
  ) {
    element.addEventListener('pointerdown', this.down, true);
    element.addEventListener('pointermove', this.hover, true);
    element.addEventListener('dblclick', this.doubleClick, true);
  }

  destroy() {
    this.release();
    this.element.removeEventListener('pointerdown', this.down, true);
    this.element.removeEventListener('pointermove', this.hover, true);
    this.element.removeEventListener('dblclick', this.doubleClick, true);
    this.listeners.clear();
  }

  get dragging() {
    return this.drag !== null;
  }

  set(marks: AlertMark[]) {
    this.marks = marks;
    if (this.drag && !marks.some((m) => m.id === this.drag!.id)) this.release();
    this.sync();
  }

  /** Recreates the lines on a new price series. */
  attach() {
    this.lines.clear();
    this.sync();
  }

  /** Calls back whenever a line moves on screen. */
  watch(listener: (placement: AlertPlacement) => void): () => void {
    this.listeners.add(listener);
    listener(this.placement());
    return () => this.listeners.delete(listener);
  }

  /** Called after each repaint, as zooming and new prices move the lines. */
  report() {
    if (!this.listeners.size) return;
    const placement = this.placement();
    const key = JSON.stringify(placement);
    if (key === this.reported) return;
    this.reported = key;
    for (const listener of this.listeners) listener(placement);
  }

  /** Whether a position on the chart (in its own pixels) is on an alert line. */
  covers(x: number, y: number, pointerType = 'mouse'): boolean {
    return this.at(x, y, pointerType) !== null;
  }

  /** Starts dragging a line from its label or from the line itself. */
  grab(id: string, event: { pointerId: number; clientY: number }) {
    const y = this.yOf(this.priceOf(id));
    if (y === null) return;
    this.release();
    const local = event.clientY - this.element.getBoundingClientRect().top;
    this.drag = { id, pointerId: event.pointerId, offset: local - y, startY: local, price: null };
    this.element.style.cursor = 'ns-resize';
    this.host.hold(true);
    window.addEventListener('pointermove', this.move);
    window.addEventListener('pointerup', this.up);
    window.addEventListener('pointercancel', this.cancel);
    window.addEventListener('keydown', this.key, true);
    this.report();
  }

  private priceOf(id: string): number | null {
    if (this.drag?.id === id && this.drag.price !== null) return this.drag.price;
    return this.marks.find((m) => m.id === id)?.price ?? null;
  }

  private yOf(price: number | null): number | null {
    return price === null ? null : (this.host.series()?.priceToCoordinate(price) ?? null);
  }

  private placement(): AlertPlacement {
    const chart = this.host.chart();
    const marks = this.marks.flatMap(({ id }) => {
      const price = this.priceOf(id);
      const y = this.yOf(price);
      return price === null || y === null ? [] : [{ id, price, y: Math.round(y * 2) / 2 }];
    });
    return {
      marks,
      axisWidth: marks.length ? chart.priceScale('right').width() : 0,
      height: marks.length ? chart.paneSize(0).height : 0,
      dragging: this.drag?.id ?? null,
    };
  }

  private sync() {
    const series = this.host.series();
    if (!series) return;
    const wanted = new Set(this.marks.map((m) => m.id));
    for (const [id, line] of this.lines) {
      if (wanted.has(id)) continue;
      series.removePriceLine(line);
      this.lines.delete(id);
    }
    for (const { id } of this.marks) {
      const options = { price: this.priceOf(id)!, color: this.host.color() };
      const line = this.lines.get(id);
      if (line) line.applyOptions(options);
      else {
        this.lines.set(id, series.createPriceLine({
          ...options, lineWidth: 1, lineStyle: LineStyle.LargeDashed, axisLabelVisible: true,
        }));
      }
    }
    this.report();
  }

  /** The alert whose line is nearest to a position on the price pane. */
  private at(x: number, y: number, pointerType: string): string | null {
    const chart = this.host.chart();
    if (x < 0 || y < 0 || x > chart.timeScale().width() || y > chart.paneSize(0).height) return null;
    let best: number = pointerType === 'touch' ? REACH.touch : REACH.mouse;
    let found: string | null = null;
    for (const { id, price } of this.marks) {
      const line = this.yOf(price);
      if (line !== null && Math.abs(line - y) <= best) [best, found] = [Math.abs(line - y), id];
    }
    return found;
  }

  private local(event: MouseEvent): [number, number] {
    const rect = this.element.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
  }

  private down = (event: PointerEvent) => {
    if (event.button !== 0 || !this.host.free()) return;
    const id = this.at(...this.local(event), event.pointerType);
    if (id) this.grab(id, event);
  };

  private hover = (event: PointerEvent) => {
    if (this.drag || !this.host.free()) return;
    if (this.at(...this.local(event), event.pointerType)) this.element.style.cursor = 'ns-resize';
  };

  private doubleClick = (event: MouseEvent) => {
    if (!this.host.free()) return;
    const id = this.at(...this.local(event), 'mouse');
    if (!id) return;
    event.stopPropagation();
    this.host.onEdit(id);
  };

  private move = (event: PointerEvent) => {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const y = this.local(event)[1];
    if (drag.price === null && Math.abs(y - drag.startY) < SLOP) return;
    const height = this.host.chart().paneSize(0).height;
    const raw = this.host.series()?.coordinateToPrice(Math.max(0, Math.min(height, y - drag.offset))) ?? null;
    if (raw === null || !Number.isFinite(raw)) return;
    const factor = 10 ** this.host.precision();
    drag.price = Math.round(raw * factor) / factor;
    this.element.style.cursor = 'ns-resize';
    this.sync();
  };

  private up = (event: PointerEvent) => {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const { id, price } = drag;
    // The new price is kept until the saved alert comes back, so it cannot flicker.
    if (price !== null) this.marks = this.marks.map((m) => (m.id === id ? { id, price } : m));
    this.release();
    this.sync();
    if (price !== null) this.host.onMove(id, price);
  };

  private cancel = () => {
    this.release();
    this.sync();
  };

  private key = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    this.cancel();
  };

  private release() {
    if (!this.drag) return;
    this.drag = null;
    window.removeEventListener('pointermove', this.move);
    window.removeEventListener('pointerup', this.up);
    window.removeEventListener('pointercancel', this.cancel);
    window.removeEventListener('keydown', this.key, true);
    this.host.hold(false);
  }
}
