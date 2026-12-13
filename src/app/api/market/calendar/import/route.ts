import { detectZone, isZone, readRows, toEvents } from '@/lib/calendar/csv';
import { errorResponse, limitClient } from '@/lib/market/server/api';
import { saveHistory } from '@/lib/market/server/calendarHistory';
import { MarketError } from '@/lib/market/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MAX_BYTES = 150_000_000;

/**
 * Imports a calendar CSV into the history the replay calendar reads.
 * `?timeZone=` names the zone the file's clock times were written in; without it the zone is found from
 * the file's US Non-Farm Payrolls rows. It writes to the server's disk, so a shared host turns it off
 * with DISABLE_CALENDAR_IMPORT=1.
 */
export async function POST(request: Request) {
  try {
    limitClient(request);
    if (process.env.DISABLE_CALENDAR_IMPORT === '1') throw new MarketError('forbidden', 'Calendar import is turned off on this server');
    if (Number(request.headers.get('content-length') ?? 0) > MAX_BYTES) throw new MarketError('bad_request', 'That file is too large (150 MB at most)');
    const csv = await request.text();
    const asked = new URL(request.url).searchParams.get('timeZone')?.trim() || '';
    if (asked && !isZone(asked)) throw new MarketError('bad_request', `"${asked}" is not a time zone name such as America/New_York`);

    const parsed = readRows(csv);
    if (parsed.missing.length) {
      throw new MarketError('bad_request', `Could not find the ${parsed.missing.join(', ')} column. The file's columns are: ${parsed.header.slice(0, 12).join(', ') || '(none)'}`);
    }
    if (!parsed.rows.length) throw new MarketError('bad_request', 'No readable rows. Check the date column format');

    const detected = asked ? null : detectZone(parsed.rows);
    const zone = asked || detected?.zone || 'UTC';
    const events = toEvents(parsed.rows, zone);
    const saved = await saveHistory(events);
    return Response.json({
      events: events.length, skipped: parsed.skipped, from: saved.from, to: saved.to, months: saved.months, zone,
      zoneSource: asked ? 'given' : detected ? 'detected' : 'assumed',
      zoneNote: detected ? `${Math.round(detected.share * 100)}% of ${detected.sample} Non-Farm Payrolls rows land at 08:30 New York time` : undefined,
      withoutClock: parsed.rows.filter((r) => !r.clock).length,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
