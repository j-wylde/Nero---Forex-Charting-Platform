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

/** A series primitive that paints onto its pane with a plain 2D context. */
export class CanvasLayer implements ISeriesPrimitive<Time> {
  private requestUpdate: (() => void) | null = null;
  private views: IPrimitivePaneView[];
  axis: ISeriesPrimitiveAxisView[] = [];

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
    return this.axis;
  }

  refresh() {
    this.requestUpdate?.();
  }
}
