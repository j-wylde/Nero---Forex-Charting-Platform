import { errorResponse, limitClient } from '@/lib/market/server/api';
import { getCalendar } from '@/lib/market/server/calendar';
import { archiveDay } from '@/lib/market/server/calendarArchive';
import { importDay } from '@/lib/market/server/calendarImport';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    limitClient(request);
    const day = new URL(request.url).searchParams.get('day');
    // One past day, read from the saved weeks, for replay.
    if (day !== null) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return Response.json({ error: 'day must look like 2026-03-02' }, { status: 400 });
      // Reading the live feed first saves this week, so the current week is always covered.
      await getCalendar().catch(() => null);
      const { events, covered } = await archiveDay(day);
      return Response.json({ events, fetchedAt: Date.now(), stale: false, covered }, { headers: { 'Cache-Control': 'no-store' } });
    }
    return Response.json(await getCalendar(), { headers: { 'Cache-Control': 'private, max-age=300' } });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Loads one past day from Forex Factory into the archive, when the owner presses the button for it. */
export async function POST(request: Request) {
  try {
    limitClient(request);
    const body = (await request.json().catch(() => null)) as { day?: unknown } | null;
    return Response.json(await importDay(typeof body?.day === 'string' ? body.day : ''));
  } catch (error) {
    return errorResponse(error);
  }
}
