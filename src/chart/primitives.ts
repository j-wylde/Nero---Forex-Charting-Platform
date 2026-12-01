import type {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  ISeriesPrimitiveAxisView,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  Time,
} from 'lightweight-charts';

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0];

/** Labels supplied from outside the layer, for the price and time scales. */
export interface AxisLabels {
  price(): ISeriesPrimitiveAxisView[];
  time(): ISeriesPrimitiveAxisView[];
}

const NONE: ISeriesPrimitiveAxisView[] = [];

/** A series primitive that paints onto its pane with a plain 2D context. */
export class CanvasLayer implements ISeriesPrimitive<Time> {
  private requestUpdate: (() => void) | null = null;
  private views: IPrimitivePaneView[];
  axis: ISeriesPrimitiveAxisView[] = [];
  labels: AxisLabels | null = null;
  /** The library compares arrays by identity, so the joined one is reused. */
  private joined: { own: ISeriesPrimitiveAxisView[]; extra: ISeriesPrimitiveAxisView[]; all: ISeriesPrimitiveAxisView[] } | null = null;

  constructor(
    paint: (ctx: CanvasRenderingContext2D, width: number, height: number) => void,
    zOrder: PrimitivePaneViewZOrder = 'normal',
  ) {
    const renderer: IPrimitivePaneRenderer = {
      draw: (target: Target) =>
        target.useMediaCoordinateSpace(({ context, mediaSize }) => {
          context.save();
          paint(context, mediaSize.width, mediaSize.height);
          context.restore();
        }),
    };
    this.views = [{ zOrder: () => zOrder, renderer: () => renderer }];
  }

  attached(param: SeriesAttachedParameter<Time>) {
    this.requestUpdate = param.requestUpdate;
  }

  detached() {
    this.requestUpdate = null;
  }

  paneViews() {
    return this.views;
  }

  priceAxisViews() {
    const extra = this.labels?.price() ?? NONE;
    if (this.joined?.own !== this.axis || this.joined.extra !== extra) {
      this.joined = { own: this.axis, extra, all: [...this.axis, ...extra] };
    }
    return this.joined.all;
  }

  timeAxisViews() {
    return this.labels?.time() ?? NONE;
  }

  refresh() {
    this.requestUpdate?.();
  }
}
