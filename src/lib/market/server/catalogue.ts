import 'server-only';
import { capitalCategory, decimalsOf } from '../capital/protocol';
import { derivSocket } from '../providers/deriv';
import { getProvider, providerUsable, unusableReason } from '../providers/registry';
import {
  findSymbol, matchScore, SOURCE_ORDER, symbolByCode, symbolId, SYMBOLS, type MarketSymbol,
} from '../symbols';
import type { Category, ProviderId } from '../types';
import { TtlCache } from './cache';
import { bridgeMarkets } from './bridgeHub';
import { capitalGet } from './capitalClient';
import { biquoteGet } from './biquoteClient';
import { fastforexGet } from './fastforexClient';
import { biquoteCategory, biquotePrecision, parseSymbols } from '../biquote/protocol';
import { parseInstruments, parsePairs, type FastforexMarket } from '../fastforex/protocol';

/**
 * Each broker's own list of markets, so that everything it offers can be found,
 * not just the built-in catalogue.
 */

const LIST_TTL = 60 * 60_000;
const RETRY_AFTER_FAILURE = 60_000;

const lists = new TtlCache<MarketSymbol[]>(4);
const failures = new Map<ProviderId, { at: number; message: string }>();

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const KEY = /^[A-Za-z0-9_.\-]{1,30}$/;

function listing(source: ProviderId, code: string, details: Omit<MarketSymbol, 'id' | 'source' | 'code'>): MarketSymbol[] {
  // Markets in the built-in catalogue keep their familiar ticker.
  const builtIn = symbolByCode(source, code);
  if (builtIn) return [builtIn];
  const id = symbolId(source, code);
  // A code that reads like another market's built-in id would be mistaken for it.
  return SYMBOLS.some((s) => s.id === id) ? [] : [{ id, source, code, ...details }];
}

async function capitalList(): Promise<MarketSymbol[]> {
  const reply = await capitalGet('/api/v1/markets');
  const rows = Array.isArray(reply.body.markets) ? (reply.body.markets as Array<Record<string, unknown>>) : [];
  return rows.flatMap((row) => {
    const epic = text(row.epic);
    if (!KEY.test(epic)) return [];
    const tick = decimalsOf(Number(row.tickSize));
    const quoted = String(row.bid ?? '').split('.')[1]?.length ?? 0;
    return listing('capital', epic, {
      ticker: epic,
      name: text(row.instrumentName) || epic,
      category: capitalCategory(text(row.instrumentType), epic),
      precision: tick ?? Math.min(8, Math.max(2, quoted)),
    });
  });
}

const DERIV_MARKETS: Record<string, Category> = {
  forex: 'forex', indices: 'indices', commodities: 'commodities', cryptocurrency: 'crypto',
  synthetic_index: 'synthetics', stocks: 'stocks',
};

async function derivList(): Promise<MarketSymbol[]> {
  const reply = (await derivSocket.request({ active_symbols: 'brief' })) as unknown as { active_symbols?: unknown };
  const rows = Array.isArray(reply.active_symbols) ? (reply.active_symbols as Array<Record<string, unknown>>) : [];
  return rows.flatMap((row) => {
    const code = text(row.underlying_symbol) || text(row.symbol);
    if (!KEY.test(code)) return [];
    const market = text(row.market);
    const metal = /^frxX(AU|AG|PT|PD)/.test(code);
    return listing('deriv', code, {
      ticker: code.replace(/^(frx|cry)/, ''),
      name: text(row.underlying_symbol_name) || text(row.display_name) || code,
      category: metal ? 'metals' : (DERIV_MARKETS[market] ?? 'synthetics'),
      precision: decimalsOf(Number(row.pip_size ?? row.pip)) ?? 2,
    });
  });
}

async function mtList(): Promise<MarketSymbol[]> {
  const markets = bridgeMarkets();
  if (!markets.length) {
    throw new Error('No MetaTrader terminal has connected yet. Attach the NeroBridge Expert Advisor in your terminal (see mt-bridge/README.md).');
  }
  return markets;
}

/** BiQuote's markets that are quoting now (its catalogue holds about 1,700, of which some 280 are live). */
async function biquoteList(): Promise<MarketSymbol[]> {
  const rows = parseSymbols(await biquoteGet('/api/symbols', { liveOnly: 'true' }));
  return rows.flatMap((row) => {
    if (!KEY.test(row.name)) return [];
    const category = biquoteCategory(row.type, row.name);
    return listing('biquote', row.name, {
      ticker: row.name,
      name: row.description || row.name,
      category,
      precision: biquotePrecision(category, row.name),
      note: 'BiQuote’s feed comes from a MetaTrader broker (CFD pricing), not an exchange. Candles use the mid price.',
    });
  });
}

const FASTFOREX_NOTE = 'FastForex candles are built from the bid price and carry no volume.';

/** Every FX pair FastForex quotes (Extra or Premium plan), plus metals where the plan allows them. */
async function fastforexList(): Promise<MarketSymbol[]> {
  const found: FastforexMarket[] = parsePairs(await fastforexGet('/fx/pairs'));
  try {
    found.push(...parseInstruments(await fastforexGet('/metals/instruments')));
  } catch {
    // Metals need the Premium plan: without it the built-in metals still list.
  }
  return found.flatMap((m) => {
    if (!KEY.test(m.code)) return [];
    return listing('fastforex', m.code, {
      ticker: m.code, name: m.name, category: m.category,
      precision: m.category === 'metals' ? 3 : /JPY$|HUF$|THB$/.test(m.code) ? 3 : 5, note: FASTFOREX_NOTE,
    });
  });
}

const LOADERS: Partial<Record<ProviderId, () => Promise<MarketSymbol[]>>> = {
  capital: capitalList, deriv: derivList, mt: mtList, biquote: biquoteList, fastforex: fastforexList,
};

/** The broker's list, or null when it cannot be read at the moment. */
async function brokerList(source: ProviderId): Promise<MarketSymbol[] | null> {
  const load = LOADERS[source];
  if (!load || !providerUsable(getProvider(source)!)) return null;
  // A terminal's list is already in memory and changes as symbols are added to its Market Watch: never cached.
  if (source === 'mt') {
    try {
      const markets = await load();
      failures.delete(source);
      return markets;
    } catch (error) {
      failures.set(source, { at: Date.now(), message: error instanceof Error ? error.message : 'No terminal connected' });
      return null;
    }
  }
  const failed = failures.get(source);
  if (failed && Date.now() - failed.at < RETRY_AFTER_FAILURE) return null;
  try {
    const markets = await lists.get(source, LIST_TTL, async () => {
      const found = await load();
      if (!found.length) throw new Error('The market list was empty');
      return found;
    });
    failures.delete(source);
    return markets;
  } catch (error) {
    failures.set(source, { at: Date.now(), message: error instanceof Error ? error.message : 'Market list unavailable' });
    return null;
  }
}

export interface SourceState {
  id: ProviderId;
  usable: boolean;
  /** Why the broker's markets are missing or incomplete. */
  message?: string;
}

export interface SearchResult {
  markets: MarketSymbol[];
  sources: SourceState[];
  total: number;
}

/** Everything a broker offers: its own list where available, else the catalogue. */
async function offered(source: ProviderId): Promise<{ markets: MarketSymbol[]; state: SourceState }> {
  const provider = getProvider(source)!;
  const builtIn = SYMBOLS.filter((s) => s.source === source);
  if (!providerUsable(provider)) return { markets: [], state: { id: source, usable: false, message: unusableReason(provider) } };
  const list = await brokerList(source);
  if (!list) {
    return { markets: builtIn, state: { id: source, usable: true, message: LOADERS[source] ? failures.get(source)?.message : undefined } };
  }
  // Built-in markets first, in their familiar order; ones the broker lacks drop out.
  const available = new Set(list.map((m) => m.id));
  const known = builtIn.filter((s) => available.has(s.id));
  const knownIds = new Set(known.map((s) => s.id));
  return { markets: [...known, ...list.filter((m) => !knownIds.has(m.id))], state: { id: source, usable: true } };
}

export async function searchMarkets(options: {
  query: string;
  category: Category | 'all';
  source: ProviderId | 'all';
  limit: number;
}): Promise<SearchResult> {
  const sources = options.source === 'all' ? SOURCE_ORDER : [options.source];
  const results = await Promise.all(sources.map(offered));
  const matches = results
    .flatMap((r) => r.markets)
    .map((symbol, order) => ({ symbol, order, score: matchScore(symbol, options.query), builtIn: findBuiltIn(symbol) }))
    .filter((m) => m.score >= 0 && (options.category === 'all' || m.symbol.category === options.category))
    // Best match first, then familiar markets, keeping brokers of one market together.
    .sort((a, b) => a.score - b.score || a.builtIn - b.builtIn || a.order - b.order);
  return {
    markets: matches.slice(0, options.limit).map((m) => m.symbol),
    sources: results.map((r) => r.state),
    total: matches.length,
  };
}

const ORDER = new Map<string, number>();
for (const symbol of SYMBOLS) if (!ORDER.has(symbol.ticker)) ORDER.set(symbol.ticker, ORDER.size);
const findBuiltIn = (symbol: MarketSymbol) => (symbol.id.endsWith(`:${symbol.ticker}`) ? (ORDER.get(symbol.ticker) ?? 1e6) : 1e6);

/** Details for saved symbols that are not in the built-in catalogue. */
export async function resolveMarkets(ids: string[]): Promise<MarketSymbol[]> {
  const pending = ids.map(findSymbol).filter((s): s is MarketSymbol => Boolean(s?.pending));
  const sources = [...new Set(pending.map((s) => s.source))];
  const found = new Map<string, MarketSymbol>();
  await Promise.all(
    sources.map(async (source) => {
      for (const market of (await brokerList(source)) ?? []) found.set(market.id, market);
    }),
  );
  return pending.flatMap((s) => found.get(s.id) ?? []);
}

/** Forgets cached lists. Used by tests. */
export function clearCatalogue() {
  lists.clear();
  failures.clear();
}
