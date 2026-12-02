import { errorResponse, limitClient } from '@/lib/market/server/api';
import { getArticle } from '@/lib/market/server/article';
import { MarketError } from '@/lib/market/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** The text of a listed news story, so it can be read inside the app. */
export async function GET(request: Request) {
  try {
    limitClient(request);
    const url = new URL(request.url).searchParams.get('url') ?? '';
    if (!url || url.length > 2000) throw new MarketError('bad_request', 'Provide a story address');
    return Response.json(await getArticle(url), { headers: { 'Cache-Control': 'private, max-age=600' } });
  } catch (error) {
    return errorResponse(error);
  }
}
