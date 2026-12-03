import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sendEmail, sendWebhook, validEmail, type AlertPayload } from '@/lib/market/server/alertDelivery';

vi.mock('server-only', () => ({}));

const payload: AlertPayload = { symbol: 'BINANCE:BTCUSDT', timeframe: '1h', message: 'BTCUSDT crossed 65000', price: 65000, time: '2026-12-03T10:00:00.000Z' };

let server: Server;
let base = '';
let hits: { url: string; body: string; auth?: string }[] = [];
let failures = 0;

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      hits.push({ url: req.url ?? '', body, auth: req.headers.authorization });
      if (req.url === '/redirect') { res.writeHead(302, { Location: 'http://127.0.0.1:1/' }); return res.end(); }
      if (req.url === '/flaky' && failures > 0) { failures -= 1; res.writeHead(503); return res.end(); }
      if (req.url?.startsWith('/gone')) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"id":"x"}');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());
beforeEach(() => {
  hits = [];
  failures = 0;
  vi.unstubAllEnvs();
});

describe('webhook delivery', () => {
  it('refuses http and private addresses', async () => {
    await expect(sendWebhook('http://example.com/hook', payload)).rejects.toThrow(/https/);
    await expect(sendWebhook('https://127.0.0.1/hook', payload)).rejects.toThrow(/not allowed/);
    await expect(sendWebhook('https://169.254.169.254/latest', payload)).rejects.toThrow(/not allowed/);
    await expect(sendWebhook('https://user:pw@example.com/hook', payload)).rejects.toThrow(/credentials/);
  });

  it('posts the alert as JSON and reports success', async () => {
    vi.stubEnv('ALERTS_ALLOW_PRIVATE', '1');
    expect(await sendWebhook(`${base}/hook`, payload)).toEqual({ ok: true, status: 200 });
    expect(hits).toHaveLength(1);
    expect(JSON.parse(hits[0].body)).toMatchObject({ symbol: 'BINANCE:BTCUSDT', price: 65000, source: 'ChartingPips' });
  });

  it('retries a server error once', async () => {
    vi.stubEnv('ALERTS_ALLOW_PRIVATE', '1');
    failures = 1;
    expect(await sendWebhook(`${base}/flaky`, payload)).toEqual({ ok: true, status: 200 });
    expect(hits).toHaveLength(2);
    failures = 5;
    hits = [];
    const result = await sendWebhook(`${base}/flaky`, payload);
    expect(result).toMatchObject({ ok: false, status: 503 });
    expect(hits).toHaveLength(2);
  });

  it('does not retry a client error', async () => {
    vi.stubEnv('ALERTS_ALLOW_PRIVATE', '1');
    expect(await sendWebhook(`${base}/gone`, payload)).toMatchObject({ ok: false, status: 404 });
    expect(hits).toHaveLength(1);
  });

  it('does not follow a redirect', async () => {
    vi.stubEnv('ALERTS_ALLOW_PRIVATE', '1');
    const result = await sendWebhook(`${base}/redirect`, payload);
    expect(result).toMatchObject({ ok: false, status: 302 });
    expect(hits).toHaveLength(1);
  });
});

describe('email delivery', () => {
  it('validates addresses', () => {
    expect(validEmail('trader@example.com')).toBe(true);
    for (const bad of ['', 'no-at', 'a@b', 'a b@c.com', '<x>@y.com']) expect(validEmail(bad)).toBe(false);
  });

  it('says so when email is not set up', async () => {
    expect(await sendEmail('trader@example.com', payload)).toEqual({ ok: false, error: 'Email is not set up on this server' });
  });

  it('sends plain text through the email service with the key as a bearer header', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_test');
    vi.stubEnv('ALERT_EMAIL_FROM', 'ChartingPips <alerts@example.com>');
    vi.stubEnv('RESEND_API_URL', base);
    const result = await sendEmail('trader@example.com', payload);
    expect(result).toEqual({ ok: true, status: 200 });
    expect(hits).toHaveLength(1);
    expect(hits[0].url).toBe('/emails');
    expect(hits[0].auth).toBe('Bearer re_test');
    const sent = JSON.parse(hits[0].body);
    expect(sent.to).toEqual(['trader@example.com']);
    expect(sent.subject).toBe('ChartingPips alert: BTCUSDT');
    expect(sent.text).toContain('BTCUSDT crossed 65000');
    expect(sent.html).toBeUndefined();
  });

  it('reports a refusal by the email service', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_test');
    vi.stubEnv('ALERT_EMAIL_FROM', 'alerts@example.com');
    vi.stubEnv('RESEND_API_URL', `${base}/gone/`);
    const result = await sendEmail('trader@example.com', payload);
    expect(result.ok).toBe(false);
  });
});
