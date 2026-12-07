import { errorResponse, limitClient } from '@/lib/market/server/api';
import { getHistoryStart } from '@/lib/market/server/service';
import { parseTimeframe } from '@/lib/market/timeframes';
import { MarketError } from '@/lib/market/types';

export const dynamic = 'force-dynamic';

/** Where a broker's history for one timeframe begins; `earliest` is null when unknown. */
export async function GET(request: Request) {
  try {
    limitClient(request);
    const params = new URL(request.url).searchParams;
    const timeframe = parseTimeframe(params.get('tf') ?? '');
    if (!timeframe) throw new MarketError('bad_request', 'Invalid timeframe');
    const earliest = await getHistoryStart(params.get('symbol') ?? '', timeframe);
    return Response.json({ earliest }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return errorResponse(error);
  }
}
