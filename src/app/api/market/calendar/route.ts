import { errorResponse, limitClient } from '@/lib/market/server/api';
import { getCalendar } from '@/lib/market/server/calendar';
import { archiveDay } from '@/lib/market/server/calendarArchive';
import { historyDay } from '@/lib/market/server/calendarHistory';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    limitClient(request);
    const day = new URL(request.url).searchParams.get('day');
    // One past day, for replay: the imported history when it covers that day, otherwise the weeks saved from the live feed.
    if (day !== null) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) return Response.json({ error: 'day must look like 2026-03-02' }, { status: 400 });
      await getCalendar().catch(() => null); // saves the current week
      const history = await historyDay(day);
      const { events, covered } = history.covered ? history : await archiveDay(day);
      return Response.json({ events, fetchedAt: Date.now(), stale: false, covered }, { headers: { 'Cache-Control': 'no-store' } });
    }
    return Response.json(await getCalendar(), { headers: { 'Cache-Control': 'private, max-age=300' } });
  } catch (error) {
    return errorResponse(error);
  }
}
