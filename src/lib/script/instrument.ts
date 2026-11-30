import { findSymbol } from '@/lib/market/symbols';
import type { Conversion } from './lang/broker';

export interface Instrument {
  /** Currency a price is quoted in. */
  quote: string;
  conversion: Conversion;
  /** Units in one lot. */
  lotSize: number;
}

const CFD_QUOTES: Record<string, string> = { GER40: 'EUR', FRA40: 'EUR', EU50: 'EUR', UK100: 'GBP', AU200: 'AUD', HK33: 'HKD' };
const LOTS: Record<string, number> = { XAUUSD: 100, XAGUSD: 5000, XPTUSD: 100, XPDUSD: 100 };

/** How a market's profit is measured, for an account held in US dollars. */
export function instrumentFor(symbolId: string): Instrument {
  const market = findSymbol(symbolId);
  const paired = market && ['forex', 'metals', 'crypto'].includes(market.category);
  const ticker = market?.ticker ?? symbolId;
  // Currencies are only read from a plain six-letter pair; other codes are taken as dollars.
  const pair = paired && /^[A-Z]{6}$|^[A-Z]{3,5}USD$/.test(ticker);
  const quote = pair ? ticker.slice(-3) : (CFD_QUOTES[ticker] ?? 'USD');
  const conversion: Conversion = quote === 'USD' ? 'quote' : pair && ticker.startsWith('USD') ? 'base' : 'none';
  const lotSize = market?.category === 'forex' ? 100_000 : (LOTS[ticker] ?? 1);
  return { quote, conversion, lotSize };
}
