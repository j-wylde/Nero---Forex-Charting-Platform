import { errorResponse } from '@/lib/market/server/api';
import { readBridgeRequest } from '@/lib/market/server/bridgeAccess';
import { ingestSync } from '@/lib/market/server/bridgeHub';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** A sync holds a symbol list and a few hundred quotes: well under this. */
const MAX_BYTES = 2_000_000;

/**
 * The MetaTrader Expert Advisor's heartbeat. It sends what its terminal can see
 * and is answered with what the app wants next: history to read, markets to watch.
 */
export async function POST(request: Request) {
  try {
    const body = await readBridgeRequest(request, MAX_BYTES);
    return new Response(ingestSync(body), { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
  } catch (error) {
    return errorResponse(error);
  }
}
