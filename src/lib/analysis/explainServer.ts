import 'server-only';
import { DEFAULT_LIMITS } from '@/lib/entitlements';
import { LimiterTable } from '@/lib/market/server/api';
import { MarketError } from '@/lib/market/types';
import { buildPrompt, type ExplainRequest } from './explain';

const ENDPOINT = 'https://api.anthropic.com/v1/messages';
const DEFAULT_MODEL = 'claude-sonnet-5-5';
const DEFAULT_MAX_TOKENS = 600;
const PER_DAY = DEFAULT_LIMITS.ai_explanations_per_day ?? 20;

/** One day's budget per sender, refilled steadily. Held in memory: it resets when the server restarts. */
const daily = new LimiterTable(5000, PER_DAY, PER_DAY / 86400);

export const explanationEnabled = () => Boolean(process.env.ANTHROPIC_API_KEY?.trim());

const tokens = () => {
  const n = Number(process.env.ANALYST_MAX_TOKENS);
  return Number.isInteger(n) && n >= 50 && n <= 2000 ? n : DEFAULT_MAX_TOKENS;
};

/**
 * Asks the model to explain the findings. The key is read here, on the server, and goes only in
 * the request header; the reply is returned as text for the page to show as plain text.
 */
export async function explainFindings(request: ExplainRequest, senderId: string): Promise<string> {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) throw new MarketError('not_configured', 'The AI explanation is not set up on this server');
  const wait = daily.take(senderId);
  if (wait) throw new MarketError('rate_limited', `You have used today’s ${PER_DAY} AI explanations`, wait);
  const { system, user } = buildPrompt(request);
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: process.env.ANALYST_MODEL?.trim() || DEFAULT_MODEL,
      max_tokens: tokens(),
      system,
      messages: [{ role: 'user', content: user }],
    }),
    signal: AbortSignal.timeout(30_000),
  }).catch(() => null);
  // The status only: a wrong key or model name shows up here for the operator. Never the headers or the body.
  if (!response?.ok) console.error('[analyst-explain] upstream status', response ? response.status : 'no response');
  if (!response?.ok) throw new MarketError('upstream', 'The AI service could not explain this right now. Try again later');
  const data = (await response.json().catch(() => null)) as { content?: Array<{ type?: string; text?: unknown }> } | null;
  const out = (data?.content ?? []).filter((c) => c.type === 'text' && typeof c.text === 'string').map((c) => c.text as string).join('\n').trim();
  if (!out) throw new MarketError('upstream', 'The AI service sent no explanation');
  return out.slice(0, 4000);
}
