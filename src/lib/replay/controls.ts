'use client';

import { useReplay } from '@/store/replay';
import { activePane } from '@/store/runtime';

let stepping = false;

/** Moves replay one bar of the selected chart; every chart follows the clock. */
export async function stepReplay(direction: 1 | -1): Promise<boolean> {
  const session = activePane().replay;
  const replay = useReplay.getState();
  if (!session || replay.status !== 'on' || stepping) return false;
  stepping = true;
  try {
    if (direction < 0) {
      // Going back undoes what the account did after that moment: trades opened
      // later disappear, exits made later are undone, and the balance follows.
      const to = session.previousTime();
      if (to !== null) replay.rewind(to);
      return to !== null;
    }
    const next = await session.nextTime();
    // The user may have left replay or changed charts while data loaded.
    if (useReplay.getState().status !== 'on' || activePane().replay !== session) return false;
    if (next === null) {
      useReplay.setState({ playing: false });
      return false;
    }
    useReplay.setState({ now: next });
    return true;
  } catch {
    useReplay.setState({ playing: false });
    return false;
  } finally {
    stepping = false;
  }
}

export function togglePlay() {
  const { status, playing } = useReplay.getState();
  if (status === 'on') useReplay.setState({ playing: !playing });
}
