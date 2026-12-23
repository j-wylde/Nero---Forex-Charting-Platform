/** Remembers which request is the newest, so a late reply to an older one can be ignored. */
export function latestOnly() {
  let current = 0;
  return {
    start: () => (current += 1),
    isCurrent: (token: number) => token === current,
    /** Makes every request started so far stale. */
    cancel: () => { current += 1; },
  };
}
