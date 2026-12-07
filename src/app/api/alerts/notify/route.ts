import { errorResponse, LimiterTable, limitClient } from '@/lib/market/server/api';
import { alertSender } from '@/lib/market/server/alertAccess';
import { sendEmail, sendWebhook, validEmail, type AlertPayload } from '@/lib/market/server/alertDelivery';
import { MarketError } from '@/lib/market/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Each account gets a few alert emails an hour and a few more webhooks a minute. */
const emailLimits = new LimiterTable(5000, 20, 20 / 3600);
const webhookLimits = new LimiterTable(5000, 30, 0.5);

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '');

/** Sends a fired alert to the webhook and/or the email address the alert has. */
export async function POST(request: Request) {
  try {
    limitClient(request);
    const sender = await alertSender();
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) throw new MarketError('bad_request', 'Send the alert as JSON');
    const payload: AlertPayload = {
      symbol: text(body.symbol, 60),
      timeframe: text(body.timeframe, 20),
      message: text(body.message, 500),
      price: Number.isFinite(body.price) ? (body.price as number) : 0,
      time: text(body.time, 40),
    };
    const webhookUrl = text(body.webhookUrl, 2000);
    const email = text(body.email, 254);
    if (!payload.symbol || !payload.message) throw new MarketError('bad_request', 'The alert needs a market and a message');
    if (!webhookUrl && !email) throw new MarketError('bad_request', 'Give a webhook address or an email address');
    if (email && !validEmail(email)) throw new MarketError('bad_request', 'That email address is not valid');
    if (email && !sender.emails.includes(email.toLowerCase())) {
      throw new MarketError('forbidden', 'Alert emails can only be sent to the confirmed address on your account');
    }
    if (email) {
      const wait = emailLimits.take(sender.id);
      if (wait) throw new MarketError('rate_limited', 'Too many alert emails. Try again later', wait);
    }
    if (webhookUrl) {
      const wait = webhookLimits.take(sender.id);
      if (wait) throw new MarketError('rate_limited', 'Too many webhook alerts. Try again shortly', wait);
    }
    const [webhook, mail] = await Promise.all([
      webhookUrl ? sendWebhook(webhookUrl, payload) : undefined,
      email ? sendEmail(email, payload) : undefined,
    ]);
    return Response.json({ webhook, email: mail });
  } catch (error) {
    return errorResponse(error);
  }
}
