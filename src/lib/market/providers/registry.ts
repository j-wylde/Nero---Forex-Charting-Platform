import 'server-only';
import type { ProviderId } from '../types';
import { binance } from './binance';
import { biquote } from './biquote';
import { capital } from './capital';
import { deriv } from './deriv';
import { fastforex } from './fastforex';
import { mt } from './mt';
import { tickstream } from './tickstream';
import type { MarketDataProvider } from './types';

export const PROVIDERS: readonly MarketDataProvider[] = [binance, deriv, capital, tickstream, mt, biquote, fastforex];

export function getProvider(id: ProviderId): MarketDataProvider | undefined {
  return PROVIDERS.find((p) => p.id === id);
}

/**
 * A keyed broker's data is licensed to the account holder, so a production
 * deployment serves it only behind the site password.
 */
export function keyedDataAllowed(): boolean {
  return process.env.NODE_ENV !== 'production' || Boolean(process.env.SITE_ACCESS_PASSWORD);
}

export const providerUsable = (p: MarketDataProvider) => p.isConfigured() && (!p.requiresKey || keyedDataAllowed());

/** What to tell the user when a broker cannot be used. */
export function unusableReason(p: MarketDataProvider): string {
  if (p.id === 'capital') {
    if (!p.isConfigured()) {
      return 'Capital.com is not set up. Add CAPITAL_API_KEY, CAPITAL_IDENTIFIER and CAPITAL_API_PASSWORD to the server environment and restart.';
    }
    return 'Capital.com data is switched off on a public deployment until SITE_ACCESS_PASSWORD is set.';
  }
  if (p.id === 'mt') {
    if (!p.isConfigured()) {
      return 'The MetaTrader bridge is not set up. Set MT_BRIDGE_TOKEN (at least 16 characters) in the server environment, restart, then attach the NeroBridge Expert Advisor in your terminal. See mt-bridge/README.md.';
    }
    return 'MetaTrader data is switched off on a public deployment until SITE_ACCESS_PASSWORD is set.';
  }
  if (p.id === 'fastforex') {
    if (!p.isConfigured()) return 'FastForex is not set up. Add FASTFOREX_API_KEY to .env.local (see .env.example) and restart.';
    return 'FastForex data is switched off on a public deployment until SITE_ACCESS_PASSWORD is set.';
  }
  if (p.id === 'tickstream') {
    if (!p.isConfigured()) return 'Tick-stream is not set up. Add TICKSTREAM_API_KEY to the server environment and restart.';
    return 'Tick-stream data is switched off on a public deployment until SITE_ACCESS_PASSWORD is set.';
  }
  return `${p.label} is switched off on this server.`;
}
