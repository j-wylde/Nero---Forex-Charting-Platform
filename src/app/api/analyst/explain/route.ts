import { parseExplainRequest } from '@/lib/analysis/explain';
import { explainFindings, explanationEnabled } from '@/lib/analysis/explainServer';
import { alertSender } from '@/lib/market/server/alertAccess';
import { errorResponse, limitClient } from '@/lib/market/server/api';
import { MarketError } from '@/lib/market/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Whether this server can write explanations. Never says anything about the key itself. */
export async function GET() {
  return Response.json({ enabled: explanationEnabled() });
}

/** Explains the findings the browser sends (never bars). Signed-in users only; 20 a day each. */
export async function POST(request: Request) {
  try {
    limitClient(request);
    if (!explanationEnabled()) throw new MarketError('not_configured', 'The AI explanation is not set up on this server');
    const sender = await alertSender('ask for an AI explanation');
    const body = await request.json().catch(() => null);
    const text = await explainFindings(parseExplainRequest(body), sender.id);
    return Response.json({ text });
  } catch (error) {
    return errorResponse(error);
  }
}
