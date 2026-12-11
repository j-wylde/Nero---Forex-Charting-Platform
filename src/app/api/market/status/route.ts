import { keyedDataAllowed, PROVIDERS } from '@/lib/market/providers/registry';
import { bridgeStatuses } from '@/lib/market/server/bridgeHub';

export const dynamic = 'force-dynamic';

/** Reports which brokers are usable. Never includes key values. */
export function GET() {
  return Response.json({
    providers: PROVIDERS.map((p) => ({
      id: p.id,
      label: p.label,
      requiresKey: p.requiresKey,
      configured: p.isConfigured(),
      blocked: p.requiresKey && p.isConfigured() && !keyedDataAllowed(),
      live: p.liveMode().kind,
    })),
    // Terminals that have connected through the MetaTrader bridge, if any.
    terminals: bridgeStatuses(),
  });
}
