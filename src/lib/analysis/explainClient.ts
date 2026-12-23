import type { ExplainRequest } from './explain';

/** Whether this server can write explanations (it needs an ANTHROPIC_API_KEY). False if it cannot be asked. */
export async function explainEnabled(): Promise<boolean> {
  try {
    const response = await fetch('/api/analyst/explain');
    const body = (await response.json()) as { enabled?: unknown };
    return body.enabled === true;
  } catch {
    return false;
  }
}

/** Asks our server for an explanation of the findings. Throws with a message the panel can show as it is. */
export async function requestExplanation(req: ExplainRequest, signal?: AbortSignal): Promise<string> {
  let response: Response;
  try {
    response = await fetch('/api/analyst/explain', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(req), signal,
    });
  } catch {
    throw new Error('The server could not be reached');
  }
  const body = (await response.json().catch(() => null)) as { text?: unknown; error?: { message?: unknown } } | null;
  if (response.ok && typeof body?.text === 'string') return body.text;
  const message = body?.error?.message;
  throw new Error(typeof message === 'string' ? message : 'The explanation failed');
}
