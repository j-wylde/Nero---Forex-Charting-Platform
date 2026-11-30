import { findSymbol } from '@/lib/market/symbols';

/**
 * Accepts JSON exports, or any text list such as "DERIV:EURUSD, BTCUSD". A
 * broker this app does not have (e.g. "FX:EURUSD") falls back to the preferred one.
 */
export function parseWatchlist(text: string): string[] {
  let tokens: unknown[] = [];
  try {
    const json = JSON.parse(text);
    tokens = Array.isArray(json) ? json : Array.isArray(json?.symbols) ? json.symbols : [];
  } catch {
    tokens = text.split(/[\s,;]+/);
  }
  const found = tokens.flatMap((token) => {
    if (typeof token !== 'string') return [];
    const colon = token.indexOf(':');
    const key = token.slice(colon + 1);
    const exact = colon > 0 ? findSymbol(token) : undefined;
    const symbol = exact && !exact.pending ? exact : (findSymbol(key.replace(/[/_-]/g, '')) ?? exact);
    return symbol ? [symbol.id] : [];
  });
  return [...new Set(found)];
}
