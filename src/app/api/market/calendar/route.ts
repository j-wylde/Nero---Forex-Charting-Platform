import { errorResponse, limitClient } from '@/lib/market/server/api';
import { getCalendar } from '@/lib/market/server/calendar';
import { archiveDay } from '@/lib/market/server/calendarArchive';
import { ensureDay } from '@/lib/market/server/calendarImport';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    limitClient(request);
    const day = new URL(request.url).searchParams.get('day');
    // One past day, for replay: from the saved weeks, loading its week from JBlanked the first time.
    if (day !== null) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return Response.json({ error: 'day must look like 2026-03-02' }, { status: 400 });
      // The live feed saves the current week, so this week never costs a JBlanked request.
      await getCalendar().catch(() => null);
      await ensureDay(day);
      const { events, covered } = await archiveDay(day);
      return Response.json({ events, fetchedAt: Date.now(), stale: false, covered }, { headers: { 'Cache-Control': 'no-store' } });
    }
    return Response.json(await getCalendar(), { headers: { 'Cache-Control': 'private, max-age=300' } });
  } catch (error) {
    return errorResponse(error);
  }
}
