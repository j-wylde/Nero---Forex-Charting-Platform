import { errorResponse, limitClient } from '@/lib/market/server/api';
import { searchMarkets } from '@/lib/market/server/catalogue';
import { CATEGORY_LABELS, SOURCE_NAMES } from '@/lib/market/symbols';
import { MarketError, type Category, type ProviderId } from '@/lib/market/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Searches every market the configured brokers offer. */
export async function GET(request: Request) {
  try {
    limitClient(request);
    const params = new URL(request.url).searchParams;
    const query = (params.get('q') ?? '').slice(0, 60);
    const category = params.get('category') ?? 'all';
    const source = params.get('source') ?? 'all';
    if (category !== 'all' && !Object.hasOwn(CATEGORY_LABELS, category)) throw new MarketError('bad_request', 'Unknown category');
    if (source !== 'all' && !Object.hasOwn(SOURCE_NAMES, source)) throw new MarketError('bad_request', 'Unknown source');
    const result = await searchMarkets({
      query, category: category as Category | 'all', source: source as ProviderId | 'all', limit: 150,
    });
    return Response.json(result, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return errorResponse(error);
  }
}
