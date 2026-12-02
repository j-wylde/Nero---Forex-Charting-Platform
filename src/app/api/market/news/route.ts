import { errorResponse, limitClient } from '@/lib/market/server/api';
import { getNews } from '@/lib/market/server/news';
import { MarketError } from '@/lib/market/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    limitClient(request);
    const symbol = new URL(request.url).searchParams.get('symbol') ?? '';
    if (!symbol || symbol.length > 60) throw new MarketError('bad_request', 'Provide a symbol');
    return Response.json(await getNews(symbol), { headers: { 'Cache-Control': 'private, max-age=120' } });
  } catch (error) {
    return errorResponse(error);
  }
}
