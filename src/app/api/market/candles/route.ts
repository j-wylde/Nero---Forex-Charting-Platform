import { errorResponse, limitClient } from '@/lib/market/server/api';
import { getCandles } from '@/lib/market/server/service';
import { parseTimeframe } from '@/lib/market/timeframes';
import { MarketError } from '@/lib/market/types';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    limitClient(request);
    const params = new URL(request.url).searchParams;
    const timeframe = parseTimeframe(params.get('tf') ?? '');
    if (!timeframe) throw new MarketError('bad_request', 'Invalid timeframe');
    const limit = Number(params.get('limit') ?? 500);
    if (!Number.isInteger(limit) || limit < 1 || limit > 2000) {
      throw new MarketError('bad_request', 'limit must be between 1 and 2000');
    }
    const beforeRaw = params.get('before');
    const before = beforeRaw === null ? undefined : Number(beforeRaw);
    if (before !== undefined && (!Number.isInteger(before) || before <= 0)) {
      throw new MarketError('bad_request', 'before must be a UNIX timestamp in seconds');
    }

    const body = await getCandles({ symbol: params.get('symbol') ?? '', timeframe, limit, before });
    return Response.json(body, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return errorResponse(error);
  }
}
