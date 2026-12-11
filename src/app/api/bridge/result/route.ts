import { BRIDGE_NAME } from '@/lib/market/bridge/protocol';
import { errorResponse } from '@/lib/market/server/api';
import { readBridgeRequest } from '@/lib/market/server/bridgeAccess';
import { ingestResult } from '@/lib/market/server/bridgeHub';
import { MarketError } from '@/lib/market/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** 5000 bars of a few dozen characters each. */
const MAX_BYTES = 1_000_000;

/** The Expert Advisor's answer to a history request from the last sync. */
export async function POST(request: Request) {
  try {
    const body = await readBridgeRequest(request, MAX_BYTES);
    const params = new URL(request.url).searchParams;
    const bridge = params.get('bridge') ?? '';
    const id = params.get('id') ?? '';
    if (!BRIDGE_NAME.test(bridge) || !/^[a-f0-9]{12}$/.test(id)) throw new MarketError('bad_request', 'Name the terminal and the request');
    ingestResult(bridge, id, body);
    return new Response('OK', { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
  } catch (error) {
    return errorResponse(error);
  }
}
