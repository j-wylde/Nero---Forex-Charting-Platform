import {
  customSeriesDefaultOptions,
  type CustomData,
  type CustomSeriesOptions,
  type ICustomSeriesPaneRenderer,
  type ICustomSeriesPaneView,
  type PaneRendererCustomData,
  type Time,
} from 'lightweight-charts';
import type { KagiColumn, PnfColumn } from '@/lib/charttypes/transforms';

export type SyntheticData = CustomData<Time> & (Omit<KagiColumn, 'time'> | Omit<PnfColumn, 'time'>);

export interface SyntheticOptions extends CustomSeriesOptions {
  upColor: string;
  downColor: string;
}

type Target = Parameters<ICustomSeriesPaneRenderer['draw']>[0];
type Converter = Parameters<ICustomSeriesPaneRenderer['draw']>[1];

abstract class SyntheticView implements ICustomSeriesPaneView<Time, SyntheticData, SyntheticOptions> {
  protected data: PaneRendererCustomData<Time, SyntheticData> | null = null;
  protected options: SyntheticOptions | null = null;

  renderer(): ICustomSeriesPaneRenderer {
    return {
      draw: (target: Target, convert: Converter) => {
        target.useMediaCoordinateSpace(({ context }) => {
          const { data, options } = this;
          if (!data?.visibleRange || !options) return;
          // The visible range is half open.
          for (let i = data.visibleRange.from; i < data.visibleRange.to; i += 1) {
            const bar = data.bars[i];
            if (bar) this.drawColumn(context, bar.x, data.barSpacing, bar.originalData, (p) => convert(p) ?? 0, options);
          }
        });
      },
    };
  }

  protected abstract drawColumn(
    ctx: CanvasRenderingContext2D,
    x: number,
    spacing: number,
    item: SyntheticData,
    y: (price: number) => number,
    options: SyntheticOptions,
  ): void;

  update(data: PaneRendererCustomData<Time, SyntheticData>, options: SyntheticOptions) {
    this.data = data;
    this.options = options;
  }

  priceValueBuilder(item: SyntheticData) {
    return [item.high, item.low, item.close];
  }

  isWhitespace(item: SyntheticData | { time: Time }): item is { time: Time } {
    return (item as SyntheticData).close === undefined;
  }

  defaultOptions(): SyntheticOptions {
    return { ...customSeriesDefaultOptions, upColor: '#22ab94', downColor: '#f05261' };
  }
}

export class KagiView extends SyntheticView {
  protected drawColumn(
    ctx: CanvasRenderingContext2D, x: number, spacing: number, item: SyntheticData,
    y: (p: number) => number, options: SyntheticOptions,
  ) {
    if (!('segments' in item)) return;
    const stroke = (thick: boolean) => {
      ctx.strokeStyle = thick ? options.upColor : options.downColor;
      ctx.lineWidth = thick ? 3 : 1;
    };
    // Shoulder or waist connecting from the previous column.
    stroke(item.segments[0].thick);
    ctx.beginPath();
    ctx.moveTo(x - spacing, y(item.open));
    ctx.lineTo(x, y(item.open));
    ctx.stroke();
    for (const segment of item.segments) {
      stroke(segment.thick);
      ctx.beginPath();
      ctx.moveTo(x, y(segment.from));
      ctx.lineTo(x, y(segment.to));
      ctx.stroke();
    }
  }
}

export class PointFigureView extends SyntheticView {
  protected drawColumn(
    ctx: CanvasRenderingContext2D, x: number, spacing: number, item: SyntheticData,
    y: (p: number) => number, options: SyntheticOptions,
  ) {
    if (!('kind' in item)) return;
    const boxes = Math.round((item.high - item.low) / item.box) || 1;
    const half = Math.max(1, spacing * 0.35);
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = item.kind === 'X' ? options.upColor : options.downColor;
    for (let i = 0; i < boxes && i < 2000; i += 1) {
      const a = y(item.low + i * item.box);
      const b = y(item.low + (i + 1) * item.box);
      const top = Math.min(a, b) + 1;
      const bottom = Math.max(a, b) - 1;
      if (bottom <= top) continue;
      ctx.beginPath();
      if (item.kind === 'X') {
        ctx.moveTo(x - half, top);
        ctx.lineTo(x + half, bottom);
        ctx.moveTo(x + half, top);
        ctx.lineTo(x - half, bottom);
      } else {
        ctx.ellipse(x, (top + bottom) / 2, half, (bottom - top) / 2, 0, 0, Math.PI * 2);
      }
      ctx.stroke();
    }
  }
}
