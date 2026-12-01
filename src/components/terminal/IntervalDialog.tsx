'use client';

import { useState } from 'react';
import { parseTimeframe, timeframeLabel, timeframeSeconds } from '@/lib/market/timeframes';
import { useRuntime } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';
import { Dialog } from '@/components/ui/Dialog';

/** "2 hours" for a parsed interval. */
function describe(id: string): string {
  const tf = parseTimeframe(id)!;
  const unit = { s: 'second', m: 'minute', h: 'hour', D: 'day', W: 'week', M: 'month' }[tf.unit];
  return `${tf.count} ${unit}${tf.count === 1 ? '' : 's'}`;
}

/** Opened by typing a number over the chart: type an interval and press Enter. */
export function IntervalDialog() {
  const [value, setValue] = useState(useRuntime.getState().dialogQuery);
  const close = () => useRuntime.getState().open(null);
  const tf = parseTimeframe(value);

  return (
    <Dialog title="Change interval" onClose={close} width="max-w-xs">
      <form className="flex flex-col gap-2 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!tf || !timeframeSeconds(tf)) return;
          useWorkspace.getState().setTimeframe(tf.id);
          close();
        }}>
        <input autoFocus data-autofocus aria-label="Interval" aria-invalid={value !== '' && !tf} className="field !h-11 text-center text-lg font-semibold"
          value={value} onChange={(e) => setValue(e.target.value)}
          // The typed first character stays, with the cursor after it.
          onFocus={(e) => e.target.setSelectionRange(e.target.value.length, e.target.value.length)} />
        <p role="status" className={`text-center text-xs ${tf ? 'text-mute' : 'text-down'}`}>
          {tf ? `${describe(tf.id)} (${timeframeLabel(tf.id)}). Press Enter.` : 'Try 5, 15, 1h, 4h, 1D, 1W or 1M.'}
        </p>
      </form>
    </Dialog>
  );
}
