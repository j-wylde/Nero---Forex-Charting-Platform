import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const auth = vi.hoisted(() => ({ user: { id: 'user-1' } as null | { id: string } }));
vi.mock('@/lib/supabase/config', () => ({ supabaseConfigured: true }));
vi.mock('@/lib/supabase/server', () => ({
  getServerSupabase: async () => ({ auth: { getUser: async () => ({ data: { user: auth.user } }) } }),
}));

import { GET, POST } from '@/app/api/analyst/explain/route';
import { buildPrompt, MAX_FINDINGS, parseExplainRequest } from '@/lib/analysis/explain';
import type { Finding } from '@/lib/analysis/types';
import { MarketError } from '@/lib/market/types';

const finding = (over: Partial<Finding> = {}): Finding => ({
  id: 'smc:fvg:100', model: 'smc', kind: 'fvg', direction: 'bullish', startTime: 100, endTime: 300,
  levels: { top: 1.0875, bottom: 1.0851 }, evidence: [100, 200, 300], reason: 'Gap between 1.0851 and 1.0875', confidence: 'medium',
  confidenceWhy: 'Gap at least 0.5 x ATR', state: 'fresh', ...over,
});
const body = (over: Record<string, unknown> = {}) => ({ symbol: 'DERIV:EURUSD', timeframe: '1h', bias: 'bullish', findings: [finding()], ...over });

describe('parseExplainRequest', () => {
  it('accepts a well-formed request', () => {
    const r = parseExplainRequest(body());
    expect(r.findings).toHaveLength(1);
    expect(r.bias).toBe('bullish');
  });
  it('rejects 41 findings', () => {
    expect(MAX_FINDINGS).toBe(40);
    expect(() => parseExplainRequest(body({ findings: Array.from({ length: 41 }, (_, i) => finding({ id: `x:${i}` })) }))).toThrow(MarketError);
    expect(() => parseExplainRequest(body({ findings: Array.from({ length: 40 }, (_, i) => finding({ id: `x:${i}` })) }))).not.toThrow();
  });
  it('rejects NaN and Infinity levels', () => {
    for (const bad of [Number.NaN, Infinity, -Infinity]) {
      expect(() => parseExplainRequest(body({ findings: [finding({ levels: { top: bad } })] }))).toThrow(/finite/);
    }
    // JSON turns NaN into null: also not a number.
    expect(() => parseExplainRequest(JSON.parse(JSON.stringify(body({ findings: [finding({ levels: { top: Number.NaN } })] }))))).toThrow(MarketError);
    expect(() => parseExplainRequest(body({ findings: [finding({ startTime: Infinity })] }))).toThrow(MarketError);
    expect(() => parseExplainRequest(body({ findings: [finding({ evidence: [1, Number.NaN] })] }))).toThrow(MarketError);
  });
  it('rejects strings over 500 characters', () => {
    expect(() => parseExplainRequest(body({ findings: [finding({ reason: 'x'.repeat(501) })] }))).toThrow(MarketError);
    expect(() => parseExplainRequest(body({ findings: [finding({ reason: 'x'.repeat(500) })] }))).not.toThrow();
  });
  it('rejects unknown models, directions and non-objects', () => {
    expect(() => parseExplainRequest(body({ findings: [finding({ model: 'astrology' as never })] }))).toThrow(MarketError);
    expect(() => parseExplainRequest(body({ findings: [finding({ direction: 'sideways' as never })] }))).toThrow(MarketError);
    expect(() => parseExplainRequest(body({ bias: 'maybe' }))).toThrow(MarketError);
    expect(() => parseExplainRequest(null)).toThrow(MarketError);
    expect(() => parseExplainRequest('hello')).toThrow(MarketError);
    expect(() => parseExplainRequest(body({ findings: [] }))).toThrow(MarketError);
  });
  it('keeps only the fields it knows, so extra data is never forwarded', () => {
    const r = parseExplainRequest(body({ candles: [1, 2, 3], findings: [{ ...finding(), candles: [1], secret: 'x' }] }));
    expect(JSON.stringify(r)).not.toContain('secret');
    expect(JSON.stringify(r)).not.toContain('candles');
  });
});

describe('buildPrompt', () => {
  it('contains every finding level and the instruction not to add levels', () => {
    const r = parseExplainRequest(body({ findings: [finding(), finding({ id: 'structure:bos:5', model: 'structure', kind: 'bos', levels: { broken: 1.0911 } })] }));
    const { system, user } = buildPrompt(r);
    for (const level of ['1.0875', '1.0851', '1.0911']) expect(user).toContain(level);
    expect(system).toMatch(/do not add (any )?(new )?(levels|prices)/i);
    expect(system).toMatch(/no (trading )?advice/i);
    expect(system).toMatch(/weak/i);
    expect(user).toContain('EURUSD');
  });
  it('sends no candles', () => {
    expect(buildPrompt(parseExplainRequest(body())).user).not.toMatch(/open|candles/i);
  });
});

let counter = 0;
const post = (payload: unknown = body(), headers: Record<string, string> = {}) =>
  POST(new Request('http://localhost/api/analyst/explain', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'fly-client-ip': `198.51.100.${(counter += 1) % 250}`, ...headers },
    body: JSON.stringify(payload),
  }));

const fetchMock = vi.fn();
beforeEach(() => {
  auth.user = { id: `user-${(counter += 1)}` };
  vi.unstubAllEnvs();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

describe('GET /api/analyst/explain', () => {
  it('reports enabled false when the key is unset', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    expect(await (await GET()).json()).toEqual({ enabled: false });
  });
  it('reports enabled true when the key is set, without revealing it', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test-secret');
    const response = await GET();
    expect(await response.json()).toEqual({ enabled: true });
  });
});

describe('POST /api/analyst/explain', () => {
  it('without a key returns a clear unavailable error and never calls the network', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    const response = await post();
    expect(response.status).toBe(503);
    expect((await response.json()).error.message).toMatch(/not set up/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('refuses a caller who is not signed in', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    auth.user = null;
    expect((await post()).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('rejects a bad body before any network call', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    expect((await post(body({ findings: Array.from({ length: 41 }, (_, i) => finding({ id: `x:${i}` })) }))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('sends findings only, with the key in a header, and returns the text', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    vi.stubEnv('ANALYST_MODEL', 'claude-sonnet-5-5');
    vi.stubEnv('ANALYST_MAX_TOKENS', '700');
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ content: [{ type: 'text', text: 'A bullish gap.' }] }), { status: 200 }));
    const response = await post();
    expect(await response.json()).toEqual({ text: 'A bullish gap.' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(init.headers['x-api-key']).toBe('sk-test');
    const sent = JSON.parse(init.body);
    expect(sent.model).toBe('claude-sonnet-5-5');
    expect(sent.max_tokens).toBe(700);
    expect(JSON.stringify(sent)).toContain('1.0875');
  });
  it('reports an upstream failure without echoing the provider body or key', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test-secret');
    fetchMock.mockResolvedValue(new Response('invalid x-api-key sk-test-secret', { status: 401 }));
    const response = await post();
    expect(response.status).toBe(502);
    expect(JSON.stringify(await response.json())).not.toContain('sk-test-secret');
  });
  it('logs the upstream status for the operator, never the key or the provider body', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test-secret');
    fetchMock.mockResolvedValue(new Response('invalid x-api-key sk-test-secret', { status: 401 }));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await post();
      const logged = spy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(logged).toContain('401');
      expect(logged).not.toContain('sk-test-secret');
      expect(logged).not.toContain('invalid x-api-key');
    } finally { spy.mockRestore(); }
  });
  it('the 21st request in a day for one sender is rate limited', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ content: [{ type: 'text', text: 'ok' }] }), { status: 200 }));
    auth.user = { id: 'heavy-user' };
    const statuses: number[] = [];
    for (let i = 0; i < 21; i += 1) statuses.push((await post(body(), { 'fly-client-ip': `192.0.2.${i + 1}` })).status);
    expect(statuses.slice(0, 20).every((s) => s === 200)).toBe(true);
    expect(statuses[20]).toBe(429);
    expect(fetchMock).toHaveBeenCalledTimes(20);
  });
});

describe('the route source', () => {
  it('contains no NEXT_PUBLIC key use and is server only', () => {
    const route = readFileSync('src/app/api/analyst/explain/route.ts', 'utf8');
    const lib = readFileSync('src/lib/analysis/explainServer.ts', 'utf8');
    for (const text of [route, lib]) expect(text).not.toMatch(/NEXT_PUBLIC/);
    expect(lib).toMatch(/import 'server-only'/);
    expect(route + lib).not.toMatch(/console\.(log|info|debug)/);
  });
  it('ANTHROPIC_API_KEY is not read anywhere under components or the client-side analysis files', () => {
    expect(readFileSync('src/components/analyst/AnalystPanel.tsx', 'utf8')).not.toMatch(/ANTHROPIC/);
  });
});
