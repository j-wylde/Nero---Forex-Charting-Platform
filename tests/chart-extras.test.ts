import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as calendarRoute } from '@/app/api/market/calendar/route';
import { candleOptions, chartColors, chartTone, sanitizeCandles, sanitizeCanvas } from '@/chart/appearance';
import { CHART_THEMES } from '@/chart/theme';
import { priceAlertMarks, type Alert } from '@/lib/alerts/model';
import { currenciesFor, parseCalendarFeed } from '@/lib/calendar/feed';
import { rangeStart } from '@/lib/market/ranges';
import { getCalendar, resetCalendar } from '@/lib/market/server/calendar';

const at = (iso: string) => Date.parse(iso) / 1000;
const bar = (iso: string) => ({ time: at(iso), open: 1, high: 1, low: 1, close: 1, volume: 0 });

describe('economic calendar', () => {
  const feed = [
    { title: 'CPI m/m', country: 'USD', date: '2026-11-30T08:30:00-05:00', impact: 'High', forecast: '0.3%', previous: '0.2%' },
    { title: 'Bank Holiday', country: 'JPY', date: '2026-11-29T00:00:00-05:00', impact: 'Holiday', forecast: '', previous: '' },
    { title: '', country: 'USD', date: '2026-11-30T08:30:00-05:00', impact: 'Low' },
    { title: 'No date', country: 'USD', date: 'soon', impact: 'Low' },
    null,
  ];
  let calls = 0;
  let reply: () => Response;

  beforeEach(() => {
    calls = 0;
    reply = () => Response.json(feed);
    resetCalendar();
    vi.stubGlobal('fetch', () => { calls += 1; return Promise.resolve(reply()); });
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it('reads complete events in time order', () => {
    const events = parseCalendarFeed(feed);
    expect(events.map((e) => [e.title, e.impact])).toEqual([['Bank Holiday', 'holiday'], ['CPI m/m', 'high']]);
    expect(events[1]).toMatchObject({ time: Date.parse('2026-11-30T13:30:00Z'), currency: 'USD', forecast: '0.3%' });
    expect(parseCalendarFeed({ nope: 1 })).toEqual([]);
  });
  it('picks the currencies that matter to a market', () => {
    expect(currenciesFor({ ticker: 'EURJPY', category: 'forex' })).toEqual(['EUR', 'JPY']);
    expect(currenciesFor({ ticker: 'XAUUSD', category: 'metals' })).toEqual(['USD']);
    expect(currenciesFor({ ticker: 'GER40', category: 'indices' })).toEqual(['EUR']);
    expect(currenciesFor({ ticker: 'US30', category: 'indices' })).toEqual(['USD']);
    expect(currenciesFor({ ticker: 'R_100', category: 'synthetics' })).toEqual([]);
  });
  it('downloads at most once an hour and serves the last copy if the feed fails', async () => {
    const start = 1_000_000_000_000;
    expect(await getCalendar(start)).toMatchObject({ stale: false });
    await getCalendar(start + 59 * 60_000);
    expect(calls).toBe(1);
    reply = () => new Response('slow down', { status: 429 });
    expect(await getCalendar(start + 61 * 60_000)).toMatchObject({ stale: true, fetchedAt: start });
    await getCalendar(start + 62 * 60_000);
    expect(calls).toBe(2);
    reply = () => Response.json(feed);
    expect(await getCalendar(start + 67 * 60_000)).toMatchObject({ stale: false });
  });
  it('does not hammer a feed that has never answered', async () => {
    reply = () => new Response('<html>denied</html>');
    await expect(getCalendar(0)).rejects.toMatchObject({ code: 'upstream' });
    await expect(getCalendar(60_000)).rejects.toMatchObject({ code: 'upstream' });
    expect(calls).toBe(1);
  });
  it('can be switched off', async () => {
    vi.stubEnv('DISABLE_CALENDAR', '1');
    const response = await calendarRoute(new Request('http://local/api/market/calendar'));
    expect(response.ok).toBe(false);
    expect(calls).toBe(0);
  });
});

describe('quick ranges', () => {
  // Thursday and Friday, a weekend, then Monday and Tuesday.
  const bars = ['2026-11-19T10:00:00Z', '2026-11-20T10:00:00Z', '2026-11-20T20:00:00Z', '2026-11-23T10:00:00Z', '2026-11-24T09:00:00Z', '2026-11-24T10:00:00Z'].map(bar);

  it('counts trading days, so a weekend does not use up the range', () => {
    expect(rangeStart('1D', bars, true)).toEqual({ from: at('2026-11-24T09:00:00Z'), covered: true });
    expect(rangeStart('5D', bars, true)).toMatchObject({ covered: false });
    const week = ['16', '17', '18', '19', '20', '23', '24'].map((d) => bar(`2026-11-${d}T10:00:00Z`));
    expect(rangeStart('5D', week, true)).toEqual({ from: at('2026-11-18T10:00:00Z'), covered: true });
  });
  it('counts months and years back from the newest bar', () => {
    const daily = ['2024-01-02T00:00:00Z', '2025-11-20T00:00:00Z', '2026-01-02T00:00:00Z', '2026-11-24T00:00:00Z'].map(bar);
    expect(rangeStart('1Y', daily, true)).toEqual({ from: at('2025-11-24T00:00:00Z'), covered: true });
    expect(rangeStart('YTD', daily, true)).toEqual({ from: at('2026-01-01T00:00:00Z'), covered: true });
    expect(rangeStart('5Y', daily, true)).toMatchObject({ covered: false });
    expect(rangeStart('All', daily, true)).toEqual({ from: null, covered: false });
    expect(rangeStart('1M', [], true)).toMatchObject({ covered: false });
  });
});

describe('chart appearance', () => {
  it('keeps theme colours until they are changed', () => {
    expect(chartColors('dark')).toEqual(CHART_THEMES.dark);
    const colors = chartColors('dark', { background: '#ffffff' }, { body: true, border: true, wick: true, bodyUp: '#000000' });
    expect(colors).toMatchObject({ background: '#ffffff', up: '#000000', down: CHART_THEMES.light.down });
    // A pale background switches to the text colours that can be read on it.
    expect(colors.text).toBe(CHART_THEMES.light.text);
    expect(chartTone('light', { background: '#101010' })).toBe('dark');
  });
  it('lets borders and wicks follow the body unless set, and hides parts', () => {
    const colors = chartColors('dark');
    expect(candleOptions(colors, { body: false, border: true, wick: false, bodyUp: '#ffffff', wickUp: '#ff0000' })).toMatchObject({
      upColor: 'transparent', downColor: 'transparent', borderUpColor: colors.up, wickVisible: false, wickUpColor: '#ff0000',
    });
  });
  it('drops colours that are not plain hex values', () => {
    expect(sanitizeCandles({ border: false, bodyUp: 'red;}', wickUp: '#ABCDEF' })).toEqual({ body: true, border: false, wick: true, wickUp: '#ABCDEF' });
    expect(sanitizeCanvas({ background: 'url(x)', grid: '#123456', extra: '#000000' })).toEqual({ grid: '#123456' });
  });
});

describe('alert lines', () => {
  const alert = (patch: Partial<Alert>) =>
    ({ symbol: 'DERIV:EURUSD', status: 'active', expiresAt: null, condition: { kind: 'price', op: 'cross', value: 1.1 }, ...patch }) as Alert;
  it('shows only price alerts still being watched on that symbol', () => {
    expect(priceAlertMarks([
      alert({ id: 'shown' }), alert({ symbol: 'CAPITAL:EURUSD' }), alert({ status: 'paused' }), alert({ expiresAt: 5 }),
      alert({ condition: { kind: 'percent', percent: 1, bars: 1 } as never }),
    ], 'DERIV:EURUSD', 10)).toEqual([{ id: 'shown', price: 1.1 }]);
  });
});
