import { DRAWING_META, type Drawing } from '@/lib/drawings/model';
import { getIndicator } from '@/lib/indicators/registry';
import { findSymbol, tickerOf } from '@/lib/market/symbols';
import { timeframeLabel } from '@/lib/market/timeframes';
import type { Script } from '@/lib/script/model';
import { OP_LABELS, type Alert } from './model';

/** One line saying what an alert watches. */
export function describeAlert(alert: Alert, context: { drawings?: Drawing[]; scripts?: Script[] } = {}): string {
  const c = alert.condition;
  const precision = findSymbol(alert.symbol)?.precision ?? 5;
  const head = `${tickerOf(alert.symbol)} ${timeframeLabel(alert.timeframe)}`;
  switch (c.kind) {
    case 'price':
      return `${head}: price ${OP_LABELS[c.op]} ${c.value.toFixed(precision)}`;
    case 'percent': {
      const way = c.direction === 'either' ? 'moves' : c.direction === 'up' ? 'rises' : 'falls';
      return `${head}: price ${way} ${c.percent}% within ${c.bars} bar${c.bars === 1 ? '' : 's'}`;
    }
    case 'indicator': {
      const def = getIndicator(c.indicator);
      const plot = def && def.plots.length > 1 ? ` ${def.plots.find((p) => p.key === c.plot)?.label ?? c.plot}` : '';
      return `${head}: ${def?.short ?? c.indicator}${plot} ${OP_LABELS[c.op]} ${c.value}`;
    }
    case 'drawing': {
      const drawing = context.drawings?.find((d) => d.id === c.drawingId);
      return `${head}: price ${OP_LABELS[c.op]} ${drawing ? DRAWING_META[drawing.type].label.toLowerCase() : 'a drawn line'}`;
    }
    case 'script': {
      const name = context.scripts?.find((s) => s.id === c.scriptId)?.name ?? 'script';
      return `${head}: ${name}, “${c.title}”`;
    }
  }
}

/** Fills the {{ticker}}, {{interval}}, {{close}} and {{time}} placeholders. */
export function alertMessage(alert: Alert, description: string, price: number, at: number): string {
  const values: Record<string, string> = {
    ticker: tickerOf(alert.symbol),
    interval: alert.timeframe,
    close: price.toFixed(findSymbol(alert.symbol)?.precision ?? 5),
    time: new Date(at).toISOString(),
  };
  const text = alert.message.trim() || description;
  return text.replace(/\{\{(\w+)\}\}/g, (match, key: string) => values[key] ?? match);
}

export const validWebhook = (url: string) => {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
};
