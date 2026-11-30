import { errorResponse, limitClient } from '@/lib/market/server/api';
import { resolveMarkets } from '@/lib/market/server/catalogue';
import { MarketError } from '@/lib/market/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Details of saved symbols that came from a broker's own market list. */
export async function GET(request: Request) {
  try {
    limitClient(request);
    const ids = (new URL(request.url).searchParams.get('ids') ?? '').split(',').filter(Boolean);
    if (!ids.length || ids.length > 100) throw new MarketError('bad_request', 'Provide between 1 and 100 symbols');
    return Response.json({ markets: await resolveMarkets([...new Set(ids)]) }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return errorResponse(error);
  }
}
