'use client';

import { activePane } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';
import { findSymbol } from '@/lib/market/symbols';
import { uid } from '@/lib/uid';
import { DEFAULT_NOTIFY, type Alert, type Condition } from './model';

/** A new alert for the selected chart, starting from its current price. */
export function draftAlert(condition?: Condition): Alert {
  const { chart } = useWorkspace.getState();
  const close = activePane().legend.candle?.close ?? 0;
  // Live closes carry float noise; offer the price at the market's own precision.
  const price = Number(close.toFixed(findSymbol(chart.symbol)?.precision ?? 5));
  return {
    id: uid(),
    symbol: chart.symbol,
    timeframe: chart.timeframe,
    condition: condition ?? { kind: 'price', op: 'cross', value: price },
    frequency: 'once',
    message: '',
    notify: { ...DEFAULT_NOTIFY },
    status: 'active',
    createdAt: Date.now(),
    expiresAt: null,
    lastFiredAt: null,
    lastFiredBar: null,
  };
}
