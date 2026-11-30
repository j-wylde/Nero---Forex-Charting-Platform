import { runScript, type RunRequest } from './run';

// User scripts run here, away from the page. The interpreter walks the script
// itself (nothing is ever passed to eval), and the page can stop this thread.
self.onmessage = (event: MessageEvent<RunRequest>) => {
  self.postMessage(runScript(event.data));
};
