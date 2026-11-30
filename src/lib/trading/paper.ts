import type { Candle } from '@/lib/market/types';

export type Side = 'long' | 'short';

export interface Bracket {
  side: Side;
  stop: number | null;
  target: number | null;
}

export interface ExitFill {
  price: number;
  reason: 'stop' | 'target';
}

/**
 * Where a stop or target fills within one bar. A bar that opens beyond a level
 * fills at the open. When one bar reaches both, the stop is assumed to come
 * first, because bar data does not show the order.
 */
export function checkExit({ side, stop, target }: Bracket, bar: Candle): ExitFill | null {
  const long = side === 'long';
  if (stop !== null && (long ? bar.open <= stop : bar.open >= stop)) return { price: bar.open, reason: 'stop' };
  if (target !== null && (long ? bar.open >= target : bar.open <= target)) return { price: bar.open, reason: 'target' };
  if (stop !== null && (long ? bar.low <= stop : bar.high >= stop)) return { price: stop, reason: 'stop' };
  if (target !== null && (long ? bar.high >= target : bar.low <= target)) return { price: target, reason: 'target' };
  return null;
}

/** True when stop and target sit on the losing and winning side of the entry. */
export function validBracket({ side, stop, target }: Bracket, entry: number): boolean {
  const direction = side === 'long' ? 1 : -1;
  return (stop === null || (entry - stop) * direction > 0) && (target === null || (target - entry) * direction > 0);
}
