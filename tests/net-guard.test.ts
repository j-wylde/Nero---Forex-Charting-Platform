import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GuardedRequestError, guardedRequest, isPrivateAddress } from '@/lib/market/server/netGuard';
import { sendWebhook, type AlertPayload } from '@/lib/market/server/alertDelivery';

vi.mock('server-only', () => ({}));

const payload: AlertPayload = { symbol: 'BINANCE:BTCUSDT', timeframe: '1h', message: 'x', price: 1, time: '2026-12-06T00:00:00.000Z' };

describe('isPrivateAddress', () => {
  it('blocks IPv4 private, loopback, metadata, shared, test and multicast ranges', () => {
    for (const a of ['0.0.0.0', '10.0.0.1', '127.0.0.1', '127.8.8.8', '169.254.169.254', '172.16.0.1', '172.31.255.255', '192.168.1.1', '100.64.0.1', '198.18.0.1', '198.19.255.255', '192.0.0.1', '192.0.2.1', '198.51.100.1', '203.0.113.9', '224.0.0.1', '255.255.255.255']) {
      expect(isPrivateAddress(a), a).toBe(true);
    }
  });

  it('allows public IPv4 and IPv6', () => {
    for (const a of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '172.15.0.1', '151.101.1.1', '100.63.0.1', '198.20.0.1', '2606:4700::1111', '2a00:1450:4009:81f::200e', '64:ff9b::808:808', '::ffff:8.8.8.8', '::ffff:808:808']) {
      expect(isPrivateAddress(a), a).toBe(false);
    }
  });

  it('blocks every spelling of an internal address inside IPv6', () => {
    for (const a of ['::', '::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a9fe:a9fe', '::ffff:169.254.169.254', '::127.0.0.1', '::7f00:1', '64:ff9b::7f00:1', '64:ff9b::a9fe:a9fe', '0:0:0:0:0:ffff:7f00:1', '0000:0000:0000:0000:0000:ffff:c0a8:0001', '64:ff9b:1::1']) {
      expect(isPrivateAddress(a), a).toBe(true);
    }
  });

  it('blocks IPv6 local, link-local, multicast, 6to4, Teredo and documentation ranges', () => {
    for (const a of ['fc00::1', 'fd12::1', 'fe80::1', 'fe80::1%eth0', 'febf::1', 'fec0::1', 'ff02::1', '2002:7f00:1::', '2001:0:4136:e378:8000:63bf:3fff:fdd2', '2001:db8::1']) {
      expect(isPrivateAddress(a), a).toBe(true);
    }
  });

  it('treats anything that is not an address as unsafe', () => {
    for (const a of ['', 'localhost', 'example.com', '1.2.3', '1.2.3.4.5', '999.1.1.1', ':::', '1::2::3']) expect(isPrivateAddress(a), a).toBe(true);
  });
});

describe('webhook address guard', () => {
  it('refuses internal addresses in any spelling', async () => {
    for (const host of ['[::ffff:127.0.0.1]', '[::ffff:169.254.169.254]', '[::127.0.0.1]', '[64:ff9b::7f00:1]', '[::1]', '127.0.0.1', '169.254.169.254', '0.0.0.0']) {
      await expect(sendWebhook(`https://${host}/hook`, payload), host).rejects.toMatchObject({ code: 'forbidden' });
    }
  });

  it('refuses a name that resolves to a private address', async () => {
    await expect(sendWebhook('https://localhost/hook', payload)).rejects.toMatchObject({ code: 'forbidden' });
  });
});

describe('guardedRequest', () => {
  let server: Server;
  let port = 0;
  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === '/big') return res.end('x'.repeat(50_000));
      if (req.url === '/slow') return void setTimeout(() => res.end('late'), 2000);
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<p>ok</p>');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => server.close());

  const open = { timeoutMs: 5000, maxBytes: 1000, allowPrivate: true } as const;

  it('blocks a local name and a local literal unless the test switch is on', async () => {
    await expect(guardedRequest(new URL(`http://localhost:${port}/`), { timeoutMs: 5000, maxBytes: 1000 })).rejects.toMatchObject({ kind: 'blocked' });
    await expect(guardedRequest(new URL(`http://127.0.0.1:${port}/`), { timeoutMs: 5000, maxBytes: 1000 })).rejects.toMatchObject({ kind: 'blocked' });
    await expect(guardedRequest(new URL(`http://[::ffff:7f00:1]:${port}/`), { timeoutMs: 5000, maxBytes: 1000 })).rejects.toMatchObject({ kind: 'blocked' });
  });

  it('reads the body, up to the limit', async () => {
    const small = await guardedRequest(new URL(`http://127.0.0.1:${port}/`), open);
    expect(small.status).toBe(200);
    expect(small.body.toString()).toBe('<p>ok</p>');
    const big = await guardedRequest(new URL(`http://127.0.0.1:${port}/big`), open);
    expect(big.body.length).toBe(1000);
  });

  it('can skip the body', async () => {
    const response = await guardedRequest(new URL(`http://127.0.0.1:${port}/`), { ...open, wantBody: () => false });
    expect(response.body.length).toBe(0);
  });

  it('times out a server that does not answer', async () => {
    await expect(guardedRequest(new URL(`http://127.0.0.1:${port}/slow`), { ...open, timeoutMs: 200 })).rejects.toBeInstanceOf(GuardedRequestError);
  });
});
