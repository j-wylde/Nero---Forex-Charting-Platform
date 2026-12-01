'use client';

import { useRuntime } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';
import { Dialog } from '@/components/ui/Dialog';

/** Asked after switching the interface theme while the charts still use the other one. */
export function ThemePrompt() {
  const theme = useWorkspace((s) => s.theme);
  const close = () => useRuntime.setState({ themePrompt: false });
  const name = theme === 'light' ? 'Light' : 'Dark';

  return (
    <Dialog title={`Switch the chart to ${name} too?`} onClose={close} width="max-w-md">
      <div className="space-y-4 p-4">
        <p>You’re changing the user interface to the {name} theme. Would you like to switch the chart template’s theme too?</p>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={close}>No</button>
          <button type="button" className="btn btn-primary" autoFocus data-autofocus
            onClick={() => { useWorkspace.getState().setChartTheme(theme); close(); }}>
            Yes
          </button>
        </div>
      </div>
    </Dialog>
  );
}
