import type { RunRequest, RunResult } from './run';

export type ScriptRunner = (request: RunRequest) => Promise<RunResult>;

const failure = (message: string): RunResult => ({ ok: false, error: { message, line: 1, column: 1 } });

/** One background thread that runs scripts one at a time, with a hard time limit. */
export class ScriptWorker {
  private worker: Worker | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private abort: (() => void) | null = null;
  private disposed = false;

  constructor(private timeout = 10_000) {}

  run: ScriptRunner = (request) => {
    const result = this.queue.then(() => this.send(request));
    this.queue = result;
    return result;
  };

  private send(request: RunRequest): Promise<RunResult> {
    return new Promise((resolve) => {
      if (this.disposed) return resolve(failure('The script was stopped'));
      let worker: Worker;
      try {
        worker = this.worker ??= new Worker(new URL('./script.worker.ts', import.meta.url));
      } catch {
        return resolve(failure('This browser could not start the script engine'));
      }
      const finish = (result: RunResult, restart = false) => {
        clearTimeout(timer);
        worker.onmessage = null;
        worker.onerror = null;
        this.abort = null;
        if (restart) {
          worker.terminate();
          this.worker = null;
        }
        resolve(result);
      };
      const timer = setTimeout(() => finish(failure('The script ran too long and was stopped'), true), this.timeout);
      this.abort = () => finish(failure('The script was stopped'), true);
      worker.onmessage = (event: MessageEvent<RunResult>) => finish(event.data);
      worker.onerror = (event) => {
        event.preventDefault();
        finish(failure(`The script engine stopped: ${event.message || 'unknown error'}`), true);
      };
      worker.postMessage(request);
    });
  }

  dispose() {
    this.disposed = true;
    this.abort?.();
    this.worker?.terminate();
    this.worker = null;
  }
}
