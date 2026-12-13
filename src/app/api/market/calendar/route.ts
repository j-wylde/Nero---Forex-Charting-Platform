import { errorResponse, limitClient } from '@/lib/market/server/api';
import { getCalendar } from '@/lib/market/server/calendar';
import { archiveRange } from '@/lib/market/server/calendarArchive';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MAX_RANGE_MS = 8 * 86_400_000;

export async function GET(request: Request) {
  try {
    limitClient(request);
    const url = new URL(request.url);
    const from = Number(url.searchParams.get('from'));
    const to = Number(url.searchParams.get('to'));
    // A date range reads the saved weeks, for replay of past days.
    if (url.searchParams.has('from') || url.searchParams.has('to')) {
      if (!Number.isFinite(from) || !Number.isFinite(to) || to < from || to - from > MAX_RANGE_MS) {
        return Response.json({ error: 'Give from and to as milliseconds, at most 8 days apart' }, { status: 400 });
      }
      // Reading the live feed first saves this week, so the current week is always covered.
      await getCalendar().catch(() => null);
      const { events, covered } = await archiveRange(from, to);
      return Response.json({ events, fetchedAt: Date.now(), stale: false, covered }, { headers: { 'Cache-Control': 'private, max-age=60' } });
    }
    return Response.json(await getCalendar(), { headers: { 'Cache-Control': 'private, max-age=300' } });
  } catch (error) {
    return errorResponse(error);
  }
}
