import { errorResponse, limitClient } from '@/lib/market/server/api';
import { getCalendar } from '@/lib/market/server/calendar';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    limitClient(request);
    return Response.json(await getCalendar(), { headers: { 'Cache-Control': 'private, max-age=300' } });
  } catch (error) {
    return errorResponse(error);
  }
}
