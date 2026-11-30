import { errorResponse, limitClient } from '@/lib/market/server/api';
import { getQuotes } from '@/lib/market/server/service';
import { MarketError } from '@/lib/market/types';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    limitClient(request);
    const symbols = (new URL(request.url).searchParams.get('symbols') ?? '').split(',').filter(Boolean);
    if (!symbols.length || symbols.length > 60) {
      throw new MarketError('bad_request', 'Provide between 1 and 60 symbols');
    }
    return Response.json({ quotes: await getQuotes([...new Set(symbols)]) });
  } catch (error) {
    return errorResponse(error);
  }
}
