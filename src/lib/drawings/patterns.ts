import type { Anchor, DrawingType } from './model';

/** A measured relationship between two turning points of a pattern. */
export interface Ratio {
  /** Point indices the ratio is written between. */
  from: number;
  to: number;
  value: number;
}

/**
 * The retracement and projection ratios of a harmonic pattern, measured in
 * price. Ratios whose points have not been placed yet are left out.
 */
export function patternRatios(type: DrawingType, points: Anchor[]): Ratio[] {
  const leg = (a: number, b: number) => Math.abs(points[b].price - points[a].price);
  const list: Array<[number, number, [number, number], [number, number]]> =
    type === 'xabcd'
      ? [[0, 2, [1, 2], [0, 1]], [1, 3, [2, 3], [1, 2]], [2, 4, [3, 4], [2, 3]], [0, 4, [1, 4], [0, 1]]]
      : type === 'abcd'
        ? [[0, 2, [1, 2], [0, 1]], [1, 3, [2, 3], [1, 2]]]
        : [];
  return list.flatMap(([from, to, [a, b], [c, d]]) => {
    if (Math.max(from, to, a, b, c, d) >= points.length) return [];
    const base = leg(c, d);
    return base ? [{ from, to, value: leg(a, b) / base }] : [];
  });
}
