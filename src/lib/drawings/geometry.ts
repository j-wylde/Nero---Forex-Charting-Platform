export interface Point {
  x: number;
  y: number;
}

export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** Extends the segment a→b to the pane edge beyond b, and beyond a if both. */
export function extend(a: Point, b: Point, width: number, height: number, both: boolean): [Point, Point] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (!dx && !dy) return [a, b];
  const reach = (width + height + Math.abs(a.x) + Math.abs(a.y)) / Math.hypot(dx, dy) + 1;
  const far = { x: b.x + dx * reach, y: b.y + dy * reach };
  const near = both ? { x: a.x - dx * reach, y: a.y - dy * reach } : a;
  return [near, far];
}

/**
 * Extends a segment past its left and/or right end to the pane edge. The result
 * keeps the order of the two points.
 */
export function extendSides(a: Point, b: Point, width: number, height: number, left: boolean, right: boolean): [Point, Point] {
  if (!left && !right) return [a, b];
  const flip = b.x < a.x;
  const [start, end] = flip ? [b, a] : [a, b];
  const to = right ? extend(start, end, width, height, false)[1] : end;
  const from = left ? extend(end, start, width, height, false)[1] : start;
  return flip ? [to, from] : [from, to];
}

/** The part of a segment inside the pane, or null when none of it is. */
export function clipSegment(a: Point, b: Point, width: number, height: number): [Point, Point] | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let enter = 0;
  let leave = 1;
  for (const [p, q] of [[-dx, a.x], [dx, width - a.x], [-dy, a.y], [dy, height - a.y]]) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const t = q / p;
    if (p < 0) enter = Math.max(enter, t);
    else leave = Math.min(leave, t);
    if (enter > leave) return null;
  }
  return [{ x: a.x + dx * enter, y: a.y + dy * enter }, { x: a.x + dx * leave, y: a.y + dy * leave }];
}

/**
 * Fractional bar index for a time. Outside the data it extrapolates using the
 * bar interval, so drawings can sit in the future.
 */
export function timeToIndex(times: ArrayLike<{ time: number }>, time: number, step: number): number {
  const n = times.length;
  if (!n) return 0;
  const first = times[0].time;
  const last = times[n - 1].time;
  if (time <= first) return (time - first) / step;
  if (time >= last) return n - 1 + (time - last) / step;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid].time <= time) lo = mid;
    else hi = mid;
  }
  return lo + (time - times[lo].time) / (times[hi].time - times[lo].time);
}

export function indexToTime(times: ArrayLike<{ time: number }>, index: number, step: number): number {
  const n = times.length;
  if (!n) return 0;
  if (index <= 0) return Math.round(times[0].time + index * step);
  if (index >= n - 1) return Math.round(times[n - 1].time + (index - (n - 1)) * step);
  const lo = Math.floor(index);
  return Math.round(times[lo].time + (index - lo) * (times[lo + 1].time - times[lo].time));
}
