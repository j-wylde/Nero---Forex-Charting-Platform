import 'server-only';
import { MarketError } from '../types';
import { GuardedRequestError, guardedRequest } from './netGuard';

const env = (name: string) => process.env[name]?.trim() || '';

/** Only the test suites set this, so a webhook can point at a stand-in on this machine. Never set it on a deployment. */
const allowPrivate = () => env('ALERTS_ALLOW_PRIVATE') === '1';

export interface AlertPayload {
  symbol: string;
  timeframe: string;
  message: string;
  price: number;
  time: string;
}

export interface DeliveryResult {
  ok: boolean;
  /** The receiver's HTTP status, when it answered. */
  status?: number;
  error?: string;
}

const WEBHOOK_TIMEOUT_MS = 8000;

function assertWebhookAddress(url: URL) {
  if (url.protocol !== 'https:' && !(allowPrivate() && url.protocol === 'http:')) throw new MarketError('bad_request', 'The webhook must be a full https:// address');
  if (url.username || url.password) throw new MarketError('bad_request', 'Webhook addresses with credentials are not used');
}

/**
 * Posts an alert as JSON to the user's address, from the server, so the result can be read.
 * The address connected to is the one checked, redirects are not followed (they could lead
 * somewhere private), and a failure is retried once.
 */
export async function sendWebhook(address: string, payload: AlertPayload): Promise<DeliveryResult> {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    throw new MarketError('bad_request', 'The webhook must be a full https:// address');
  }
  assertWebhookAddress(url);
  let last: DeliveryResult = { ok: false, error: 'No answer' };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await guardedRequest(url, {
        method: 'POST',
        timeoutMs: WEBHOOK_TIMEOUT_MS,
        maxBytes: 0,
        allowPrivate: allowPrivate(),
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'ChartingPips-Alerts/1.0' },
        body: JSON.stringify({ ...payload, source: 'ChartingPips' }),
      });
      if (response.status >= 200 && response.status < 300) return { ok: true, status: response.status };
      last = { ok: false, status: response.status, error: response.status >= 300 && response.status < 400 ? 'The address redirects, which is not followed' : `The receiver answered ${response.status}` };
      // A client error will not improve by asking again.
      if (response.status < 500) return last;
    } catch (error) {
      if (error instanceof GuardedRequestError && error.kind === 'blocked') throw new MarketError('forbidden', 'This webhook address is not allowed');
      if (error instanceof GuardedRequestError && error.kind === 'unresolved') throw new MarketError('bad_request', 'The webhook address could not be found');
      last = { ok: false, error: error instanceof GuardedRequestError && error.kind === 'timeout' ? 'The receiver did not answer in time' : 'The receiver could not be reached' };
    }
  }
  return last;
}

export const emailConfigured = () => Boolean(env('RESEND_API_KEY') && env('ALERT_EMAIL_FROM'));

export const validEmail = (value: string) => value.length <= 254 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value);

/** One plain-text email through Resend (https://resend.com). The key stays on the server. */
export async function sendEmail(to: string, payload: AlertPayload): Promise<DeliveryResult> {
  if (!emailConfigured()) return { ok: false, error: 'Email is not set up on this server' };
  if (!validEmail(to)) throw new MarketError('bad_request', 'That email address is not valid');
  const base = env('RESEND_API_URL') || 'https://api.resend.com';
  try {
    const response = await fetch(`${base}/emails`, {
      method: 'POST',
      signal: AbortSignal.timeout(10_000),
      headers: { Authorization: `Bearer ${env('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: env('ALERT_EMAIL_FROM'),
        to: [to],
        subject: `ChartingPips alert: ${payload.symbol.split(':').pop()}`,
        text: `${payload.message}\n\nMarket: ${payload.symbol}\nTimeframe: ${payload.timeframe}\nPrice: ${payload.price}\nTime: ${payload.time}\n\nSent by ChartingPips. Market data may be delayed; this is not financial advice.`,
      }),
    });
    return response.ok ? { ok: true, status: response.status } : { ok: false, status: response.status, error: `The email service answered ${response.status}` };
  } catch {
    return { ok: false, error: 'The email service could not be reached' };
  }
}
