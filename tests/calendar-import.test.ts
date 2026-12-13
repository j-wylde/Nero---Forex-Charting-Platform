import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { archiveDay } from '@/lib/market/server/calendarArchive';
import { ensureDay, parseJblanked } from '@/lib/market/server/calendarImport';

vi.mock('server-only', () => ({}));

const row = (over: Record<string, unknown> = {}) => ({
  Name: 'Non-Farm Employment Change', Currency: 'USD', Category: 'Employment', Impact: 'High',
  Date: '2026.03.06 13:30:00', Actual: '151K', Forecast: '150K', Previous: '143K', ...over,
});

describe('parseJblanked', () => {
  it('maps fields and reads the date as UTC', () => {
    const [e] = parseJblanked([row()]);
    expect(e).toMatchObject({ currency: 'USD', title: 'Non-Farm Employment Change', impact: 'high', actual: '151K', forecast: '150K', previous: '143K', time: Date.UTC(2026, 2, 6, 13, 30) });
  });
  it('maps "None" to holiday, skips bad rows, and returns [] for a non-array', () => {
    const out = parseJblanked([row({ Impact: 'None', Name: 'Bank Holiday' }), row({ Date: 'nope' }), row({ Name: '' }), null]);
    expect(out).toHaveLength(1);
    expect(out[0].impact).toBe('holiday');
    expect(parseJblanked({ detail: 'x' })).toEqual([]);
  });
});

describe('ensureDay', () => {
  let dir = '';
  const now = Date.UTC(2026, 2, 20, 12);
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'imp-'));
    process.env.CALENDAR_ARCHIVE_FILE = path.join(dir, 'a.json');
    process.env.JBLANKED_API_KEY = 'k';
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    delete process.env.CALENDAR_ARCHIVE_FILE;
    delete process.env.JBLANKED_API_KEY;
    await rm(dir, { recursive: true, force: true });
  });

  it('fetches the week once, sends the key, saves it, and does not ask again', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify([row()]), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await ensureDay('2026-03-06', now);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/forex-factory/calendar/range/?from=2026-03-02&to=2026-03-09');
    expect(url).toContain('timezone=UTC');
    expect((init.headers as Record<string, string>).Authorization).toBe('Api-Key k');
    expect((await archiveDay('2026-03-06')).events[0].actual).toBe('151K');
    expect((await archiveDay('2026-03-03')).covered).toBe(true);
    await ensureDay('2026-03-04', now);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  }, 10_000);

  it('does not mark today or later days as covered', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('[]', { status: 200 })));
    await ensureDay('2026-03-18', now);
    expect((await archiveDay('2026-03-19')).covered).toBe(true);
    expect((await archiveDay('2026-03-20')).covered).toBe(false);
  }, 10_000);

  it('reports a missing key, a refused key and future days', async () => {
    delete process.env.JBLANKED_API_KEY;
    await expect(ensureDay('2026-03-06', now)).rejects.toMatchObject({ code: 'not_configured' });
    process.env.JBLANKED_API_KEY = 'k';
    vi.stubGlobal('fetch', vi.fn(async () => new Response('no', { status: 401 })));
    await expect(ensureDay('2026-03-06', now)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(ensureDay('2026-04-01', now)).rejects.toMatchObject({ code: 'bad_request' });
  }, 10_000);
});
