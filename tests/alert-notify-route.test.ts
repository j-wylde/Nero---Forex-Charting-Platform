import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const sent = vi.hoisted(() => ({ emails: [] as string[], hooks: [] as string[] }));
const auth = vi.hoisted(() => ({ configured: true, user: null as null | { id: string; email?: string; email_confirmed_at?: string } }));

vi.mock('@/lib/supabase/config', () => ({
  get supabaseConfigured() { return auth.configured; },
}));
vi.mock('@/lib/supabase/server', () => ({
  getServerSupabase: async () => ({ auth: { getUser: async () => ({ data: { user: auth.user } }) } }),
}));
vi.mock('@/lib/market/server/alertDelivery', async (original) => ({
  ...(await original<typeof import('@/lib/market/server/alertDelivery')>()),
  sendEmail: async (to: string) => { sent.emails.push(to); return { ok: true, status: 200 }; },
  sendWebhook: async (url: string) => { sent.hooks.push(url); return { ok: true, status: 200 }; },
}));

import { POST } from '@/app/api/alerts/notify/route';
import { clientAddress, LimiterTable } from '@/lib/market/server/api';

let counter = 0;
const call = (body: Record<string, unknown>, headers: Record<string, string> = {}) =>
  POST(new Request('http://localhost/api/alerts/notify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'fly-client-ip': `203.0.113.${(counter += 1) % 250}`, ...headers },
    body: JSON.stringify({ symbol: 'BINANCE:BTCUSDT', timeframe: '1h', message: 'BTC crossed 65000', price: 65000, time: 'now', ...body }),
  }));

beforeEach(() => {
  sent.emails = [];
  sent.hooks = [];
  auth.configured = true;
  auth.user = { id: 'user-1', email: 'Trader@Example.com', email_confirmed_at: '2026-12-01T00:00:00Z' };
  vi.unstubAllEnvs();
});

describe('POST /api/alerts/notify', () => {
  it('refuses a caller who is not signed in', async () => {
    auth.user = null;
    const response = await call({ email: 'victim@example.com' });
    expect(response.status).toBe(403);
    expect(sent.emails).toEqual([]);
    expect((await call({ webhookUrl: 'https://example.com/hook' })).status).toBe(403);
    expect(sent.hooks).toEqual([]);
  });

  it('refuses to email an address that is not the account’s own', async () => {
    const response = await call({ email: 'victim@example.com' });
    expect(response.status).toBe(403);
    expect(sent.emails).toEqual([]);
  });

  it('refuses email when the account address is not confirmed', async () => {
    auth.user = { id: 'user-2', email: 'new@example.com' };
    expect((await call({ email: 'new@example.com' })).status).toBe(403);
    expect(sent.emails).toEqual([]);
  });

  it('emails the confirmed account address, whatever its capitalisation', async () => {
    const response = await call({ email: 'trader@EXAMPLE.com' });
    expect(response.status).toBe(200);
    expect(sent.emails).toEqual(['trader@EXAMPLE.com']);
  });

  it('sends a webhook for a signed-in user', async () => {
    const response = await call({ webhookUrl: 'https://example.com/hook' });
    expect(response.status).toBe(200);
    expect(sent.hooks).toEqual(['https://example.com/hook']);
  });

  it('limits one account’s emails, and changing the forwarded address does not reset it', async () => {
    auth.user = { id: 'user-3', email: 'busy@example.com', email_confirmed_at: '2026-12-01T00:00:00Z' };
    let status = 200;
    for (let i = 0; i < 25 && status === 200; i += 1) status = (await call({ email: 'busy@example.com' }, { 'x-forwarded-for': `9.9.9.${i}` })).status;
    expect(status).toBe(429);
    expect(sent.emails.length).toBe(20);
  });

  it('without accounts, emails only the addresses the owner listed', async () => {
    auth.configured = false;
    vi.stubEnv('ALERT_EMAIL_ALLOWED', 'me@example.com, other@example.com');
    expect((await call({ email: 'victim@example.com' })).status).toBe(403);
    expect((await call({ email: 'ME@example.com' })).status).toBe(200);
    expect(sent.emails).toEqual(['ME@example.com']);
  });

  it('without accounts and no list, sends no email', async () => {
    auth.configured = false;
    expect((await call({ email: 'me@example.com' })).status).toBe(403);
  });
});

describe('client address and limiter table', () => {
  it('uses the platform header, and never the caller-written first forwarded entry', () => {
    const request = (headers: Record<string, string>) => new Request('http://x/', { headers });
    expect(clientAddress(request({ 'fly-client-ip': '1.2.3.4', 'x-forwarded-for': '6.6.6.6, 7.7.7.7' }))).toBe('1.2.3.4');
    expect(clientAddress(request({ 'x-forwarded-for': '6.6.6.6, 7.7.7.7' }))).toBe('7.7.7.7');
    expect(clientAddress(request({}))).toBe('local');
  });

  it('makes room by dropping the oldest key, not by forgetting everyone', () => {
    const table = new LimiterTable(2, 1, 0.001);
    expect(table.take('a')).toBe(0);
    expect(table.take('b')).toBe(0);
    expect(table.take('a')).toBeGreaterThan(0); // a is spent
    expect(table.take('c')).toBe(0); // evicts a, the oldest
    expect(table.take('b')).toBeGreaterThan(0); // b still remembered and spent
  });
});
