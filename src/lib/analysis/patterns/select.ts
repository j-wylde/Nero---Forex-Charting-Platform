import type { Finding } from '../types';

/**
 * Keeps patterns whose lives (start to end time) do not overlap, so one run of price never yields a stack of
 * near-identical patterns from sliding windows.
 *
 * Patterns that are already broken or failed come first, in the order they resolved: a resolved pattern depends
 * only on bars up to its own resolution, so a later bar can never displace it. Unbroken patterns then fill what is
 * left, newest first (the one with the newest anchor wins; on a tie the longer one).
 */
export function selectNonOverlapping(candidates: Finding[]): Finding[] {
  const resolved = candidates
    .filter((f) => f.state !== 'fresh')
    .sort((a, b) => a.endTime - b.endTime || a.startTime - b.startTime || a.id.localeCompare(b.id));
  const open = candidates
    .filter((f) => f.state === 'fresh')
    .sort((a, b) => Math.max(...b.evidence) - Math.max(...a.evidence) || a.startTime - b.startTime || a.id.localeCompare(b.id));
  const accepted: Finding[] = [];
  for (const f of [...resolved, ...open]) {
    if (accepted.every((g) => f.endTime < g.startTime || f.startTime > g.endTime)) accepted.push(f);
  }
  return accepted;
}
