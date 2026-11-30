import { errorResponse, limitClient } from '@/lib/market/server/api';
import { getProvider, providerUsable, unusableReason } from '@/lib/market/providers/registry';
import { findSymbol } from '@/lib/market/symbols';
import { MarketError } from '@/lib/market/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

const MAX_STREAMS = 24;
/** Keeps proxies from closing a quiet connection. Not counted as a sign of life. */
const KEEPALIVE_MS = 15_000;
let open = 0;

/** Relays a keyed broker's price stream to the browser as server-sent events. */
export async function GET(request: Request) {
  try {
    limitClient(request);
    const params = new URL(request.url).searchParams;
    const symbol = findSymbol(params.get('symbol') ?? '');
    if (!symbol) throw new MarketError('bad_request', 'Unknown symbol');
    const provider = getProvider(symbol.source)!;
    if (!provider.stream) throw new MarketError('unsupported', 'No price stream for this market');
    if (!providerUsable(provider)) throw new MarketError('not_configured', unusableReason(provider));
    const interval = params.get('interval') ?? '';
    if (!provider.intervals.some((i) => i.code === interval)) throw new MarketError('bad_request', 'Unknown interval');
    if (open >= MAX_STREAMS) throw new MarketError('rate_limited', 'Too many open streams', 30);

    const abort = new AbortController();
    request.signal.addEventListener('abort', () => abort.abort(), { once: true });
    const events = provider.stream(symbol.code, interval, abort.signal);
    // Connect before replying so configuration errors become normal HTTP errors.
    const first = await events.next();
    const encoder = new TextEncoder();
    open += 1;
    let released = false;
    let keepalive: ReturnType<typeof setInterval> | null = null;
    const release = () => {
      if (released) return;
      released = true;
      open -= 1;
      if (keepalive) clearInterval(keepalive);
      abort.abort();
      void events.return(undefined).catch(() => undefined);
    };
    abort.signal.addEventListener('abort', release, { once: true });

    let pending: typeof first | null = first;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        keepalive = setInterval(() => {
          try {
            controller.enqueue(encoder.encode(': keepalive\n\n'));
          } catch {
            release();
          }
        }, KEEPALIVE_MS);
      },
      async pull(controller) {
        try {
          const result = pending ?? (await events.next());
          pending = null;
          if (result.done) {
            release();
            controller.close();
            return;
          }
          const message =
            result.value === 'heartbeat'
              ? 'event: heartbeat\ndata: {}\n\n'
              : `data: ${JSON.stringify(result.value)}\n\n`;
          controller.enqueue(encoder.encode(message));
        } catch {
          release();
          try {
            controller.close();
          } catch {
            // Already closed by the reader going away.
          }
        }
      },
      cancel: release,
    });
    return new Response(body, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no',
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
