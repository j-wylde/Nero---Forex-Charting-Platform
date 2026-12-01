import { findSymbol } from '@/lib/market/symbols';
import { isSection, sectionEntry } from '@/lib/watchlist';

function symbolFor(token: string): string | null {
  const colon = token.indexOf(':');
  const key = token.slice(colon + 1);
  const exact = colon > 0 ? findSymbol(token) : undefined;
  const symbol = exact && !exact.pending ? exact : (findSymbol(key.replace(/[/_-]/g, '')) ?? exact);
  return symbol?.id ?? null;
}

/**
 * Accepts JSON exports, or any text list such as "###Majors, DERIV:EURUSD, BTCUSD".
 * A broker this app does not have (e.g. "FX:EURUSD") falls back to the preferred
 * one. Returns market ids and section headings in file order.
 */
export function parseWatchlist(text: string): string[] {
  let tokens: unknown[] = [];
  try {
    const json = JSON.parse(text);
    tokens = Array.isArray(json) ? json : Array.isArray(json?.symbols) ? json.symbols : [];
  } catch {
    // Section names may contain spaces, so they run to the next comma or line end.
    tokens = text.split(/[,;\r\n]+/).flatMap((part) => {
      const trimmed = part.trim();
      return isSection(trimmed) ? [trimmed] : trimmed.split(/\s+/);
    });
  }
  const found = tokens.flatMap((token) => {
    if (typeof token !== 'string' || !token) return [];
    const entry = isSection(token) ? sectionEntry(token) : symbolFor(token);
    return entry ? [entry] : [];
  });
  return [...new Set(found)];
}
