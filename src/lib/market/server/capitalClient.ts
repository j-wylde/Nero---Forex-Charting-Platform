import 'server-only';
import { CAPITAL_DEMO_URL, CAPITAL_LIVE_URL, CAPITAL_STREAM_URL } from '../capital/protocol';
import { MarketError } from '../types';
import { RateLimiter } from './http';

/**
 * Signed-in access to Capital.com. Capital.com keys can place trades (it offers
 * no read-only keys), so they stay on the server and only market-data requests
 * are ever made with them.
 */

export interface CapitalTokens {
  cst: string;
  securityToken: string;
  streamUrl: string;
}

export interface CapitalReply {
  status: number;
  body: Record<string, unknown>;
}

/** A session lapses ten minutes after its last use. */
const SESSION_IDLE_MS = 9 * 60_000;
/** Pause after a refused login, so a typo cannot lock the account out. */
const LOGIN_COOLDOWN_MS = 60_000;

export const capitalSettings = () => ({
  apiKey: process.env.CAPITAL_API_KEY ?? '',
  identifier: process.env.CAPITAL_IDENTIFIER ?? '',
  password: process.env.CAPITAL_API_PASSWORD ?? '',
  live: process.env.CAPITAL_ENV === 'live',
});

export const capitalConfigured = () => {
  const { apiKey, identifier, password } = capitalSettings();
  return Boolean(apiKey && identifier && password) && process.env.DISABLE_CAPITAL !== 'true';
};

const baseUrl = () => process.env.CAPITAL_API_URL || (capitalSettings().live ? CAPITAL_LIVE_URL : CAPITAL_DEMO_URL);

// Published limits: 10 requests a second, and 1 a second for signing in.
const createLimiter = () => new RateLimiter(8, 8);
let limiter = createLimiter();
let session: (CapitalTokens & { used: number }) | null = null;
let signingIn: Promise<CapitalTokens> | null = null;
let refused: { until: number; error: MarketError } | null = null;

async function send(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, cache: 'no-store', signal: AbortSignal.timeout(15_000) });
  } catch (error) {
    const reason = error instanceof Error && error.name === 'TimeoutError' ? 'timed out' : 'was unreachable';
    throw new MarketError('upstream', `Capital.com ${reason}`);
  }
}

const readJson = async (response: Response): Promise<Record<string, unknown>> => {
  const body = (await response.json().catch(() => null)) as unknown;
  return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
};

async function signIn(): Promise<CapitalTokens> {
  if (refused && refused.until > Date.now()) throw refused.error;
  const { apiKey, identifier, password } = capitalSettings();
  if (!capitalConfigured()) throw new MarketError('not_configured', 'Capital.com is not set up on this server');
  const response = await send(`${baseUrl()}/api/v1/session`, {
    method: 'POST',
    headers: { 'X-CAP-API-KEY': apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password, encryptedPassword: false }),
  });
  const body = await readJson(response);
  const cst = response.headers.get('cst');
  const securityToken = response.headers.get('x-security-token');
  if (!response.ok || !cst || !securityToken) {
    const code = typeof body.errorCode === 'string' ? ` (${body.errorCode})` : '';
    if (response.status === 429) throw new MarketError('rate_limited', 'Capital.com sign-in limit reached', 5);
    if (response.status >= 500) throw new MarketError('upstream', `Capital.com returned HTTP ${response.status}`);
    const error = new MarketError(
      'forbidden',
      `Capital.com refused the sign-in${code}. Check CAPITAL_API_KEY, CAPITAL_IDENTIFIER, CAPITAL_API_PASSWORD (the key’s own password) and CAPITAL_ENV.`,
    );
    refused = { until: Date.now() + LOGIN_COOLDOWN_MS, error };
    throw error;
  }
  refused = null;
  const host = typeof body.streamingHost === 'string' ? body.streamingHost : '';
  const streamUrl = process.env.CAPITAL_STREAM_URL || (host ? `${host.replace(/\/+$/, '')}/connect` : CAPITAL_STREAM_URL);
  session = { cst, securityToken, streamUrl, used: Date.now() };
  return session;
}

/** Current session tokens, signing in when there is none or it has lapsed. */
export function capitalTokens(): Promise<CapitalTokens> {
  if (session && Date.now() - session.used < SESSION_IDLE_MS) return Promise.resolve(session);
  signingIn ??= signIn().finally(() => {
    signingIn = null;
  });
  return signingIn;
}

/** Records that the session was just used elsewhere (the price stream's ping). */
export function touchCapitalSession(cst: string) {
  if (session?.cst === cst) session.used = Date.now();
}

async function waitForSlot() {
  for (let wait = limiter.take(); wait; wait = limiter.take()) {
    if (wait > 5) throw new MarketError('rate_limited', 'Too many Capital.com requests', wait);
    await new Promise((resolve) => setTimeout(resolve, wait * 1000));
  }
}

/** A signed-in GET. Statuses 400 and 404 are returned for the caller to interpret. */
export async function capitalGet(path: string, retried = false): Promise<CapitalReply> {
  const tokens = await capitalTokens();
  await waitForSlot();
  const response = await send(`${baseUrl()}${path}`, {
    headers: { CST: tokens.cst, 'X-SECURITY-TOKEN': tokens.securityToken },
  });
  if (response.status === 401 && !retried) {
    // The session ended early, e.g. after signing in somewhere else.
    if (session?.cst === tokens.cst) session = null;
    return capitalGet(path, true);
  }
  if (response.status === 429) throw new MarketError('rate_limited', 'Capital.com rate limit reached', 2);
  if (response.status === 401 || response.status === 403) {
    throw new MarketError('forbidden', 'Capital.com refused this request');
  }
  if (!response.ok && response.status !== 400 && response.status !== 404) {
    throw new MarketError('upstream', `Capital.com returned HTTP ${response.status}`);
  }
  if (session?.cst === tokens.cst) session.used = Date.now();
  return { status: response.status, body: await readJson(response) };
}

/** Forgets the session and any cooldown. Used by tests. */
export function resetCapitalClient() {
  session = null;
  signingIn = null;
  refused = null;
  limiter = createLimiter();
}
