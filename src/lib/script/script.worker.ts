import type { RunRequest, RunResult } from './run';
import { runPineScript } from './pinets-runner';

// PineTS is the active native-Pine runtime. The legacy AST interpreter remains
// in lang/ for reference and existing unit coverage, but app executions do not call it.
self.onmessage = async (event: MessageEvent<RunRequest>) => {
  try {
    self.postMessage(await runPineScript(event.data));
  } catch (error) {
    self.postMessage({
      ok: false,
      error: { message: error instanceof Error ? error.message : String(error), line: 1, column: 1 },
    } satisfies RunResult);
  }
};
