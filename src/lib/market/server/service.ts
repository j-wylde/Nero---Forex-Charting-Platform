import 'server-only';
import { aggregateCandles, normalizeCandles } from '../candles';
import { getProvider, PROVIDERS, providerUsable, unusableReason } from '../providers/registry';
import { pickInterval, type MarketDataProvider } from '../providers/types';
import { findSymbol } from '../symbols';
import { bucketStart, requireTimeframe, timeframeSeconds, type Timeframe } from '../timeframes';
import { MarketError, type CandleResponse, type Quote } from '../types';
import { TtlCache } from './cache';

export interface CandleRequest {
  /** "BROKER:KEY"; the broker is part of the market, so series never mix sources. */
  symbol: string;
  timeframe: Timeframe;
  limit: number;
  before?: number;
}

/** A first page this large on a weekly or longer chart reads the whole history. */
export const FULL_HISTORY_LIMIT = 600;
const FULL_HISTORY_BARS = 30_000;
const FULL_HISTORY_PAGES = 40;

const candleCache = new TtlCache<CandleResponse>();
const quoteCache = new TtlCache<Quote[]>(100);

export function clearMarketCaches() {
  candleCache.clear();
  quoteCache.clear();
  startCache.clear();
}

/** Weeks and longer are short series, so they are loaded from the very start. */
const wantsFullHistory = ({ timeframe, limit, before }: CandleRequest) =>
  !before && limit >= FULL_HISTORY_LIMIT && (timeframe.unit === 'W' || timeframe.unit === 'M');

async function loadFrom(
  provider: MarketDataProvider,
  sourceSymbol: string,
  request: CandleRequest,
): Promise<CandleResponse> {
  const { timeframe, limit, before } = request;
  const picked = pickInterval(provider.intervals, timeframe, requireTimeframe, timeframeSeconds);
  if (!picked) {
    throw new MarketError('unsupported', `${provider.label} cannot supply the ${timeframe.id} timeframe`);
  }
  const nativeTf = requireTimeframe(picked.interval.timeframe);
  const ratio = picked.exact
    ? 1
    : Math.ceil(timeframeSeconds(timeframe) / timeframeSeconds(nativeTf));
  const full = wantsFullHistory(request);

  // Page the provider until there are enough source bars for the request.
  const wanted = full ? FULL_HISTORY_BARS : Math.min(limit * ratio, provider.maxBarsPerRequest * 3);
  const pages: CandleResponse['candles'][] = [];
  let count = 0;
  let cursor = before;
  let hasMore = true;
  while (count < wanted && hasMore && pages.length < FULL_HISTORY_PAGES) {
    let page;
    try {
      page = await provider.fetchBars({
        symbol: sourceSymbol,
        interval: picked.interval.code,
        limit: Math.min(wanted - count, provider.maxBarsPerRequest),
        before: cursor,
      });
    } catch (error) {
      // Part of a long history is still useful; the rest loads on scrolling back.
      if (full && pages.length) break;
      throw error;
    }
    hasMore = page.hasMore && page.bars.length > 0;
    if (page.bars.length === 0) break;
    const oldest = Math.min(...page.bars.map((b) => b.time));
    // A provider that repeats itself has nothing older to give.
    if (cursor !== undefined && oldest >= cursor) {
      hasMore = false;
      break;
    }
    pages.push(page.bars);
    count += page.bars.length;
    cursor = oldest;
  }

  const clean = normalizeCandles(pages.reverse().flat());
  let candles = clean.candles;
  let forming: CandleResponse['candles'] = [];

  if (!picked.exact && candles.length) {
    const source = candles;
    candles = aggregateCandles(source, timeframe);
    // The oldest bucket may be missing earlier parts. With more history to come
    // it is left for the next page; where a broker's window simply starts
    // part-way through it, it is never shown.
    const cutOff = provider.windowedHistory && source[0].time > candles[0].time;
    if (candles.length > 1 && (hasMore || cutOff)) candles = candles.slice(1);
    else if (cutOff && before) candles = [];
    if (!before) {
      const newest = candles[candles.length - 1].time;
      forming = source.filter((c) => bucketStart(c.time, timeframe) === newest);
    }
  }

  if (!candles.length && !before) {
    throw new MarketError('no_data', `${provider.label} returned no data for this market`);
  }

  const shift = provider.sessionShiftFor?.(sourceSymbol) ?? provider.sessionShift;

  return {
    candles,
    source: provider.id,
    sourceSymbol,
    hasMore,
    aggregatedFrom: picked.exact ? null : picked.interval.timeframe,
    forming,
    nativeInterval: picked.interval.code,
    live: provider.liveMode(),
    rejected: clean.rejected,
    ...(provider.delaySeconds?.() ? { delaySeconds: provider.delaySeconds() } : {}),
    ...(shift && (timeframe.unit === 'D' || timeframe.unit === 'W' || timeframe.unit === 'M')
      ? { sessionShift: shift }
      : {}),
  };
}

function ttlFor(request: CandleRequest): number {
  if (request.before) return 10 * 60_000;
  // A whole history is several requests; reconciliation keeps its end fresh.
  return wantsFullHistory(request) ? 60_000 : 1_000;
}

export async function getCandles(request: CandleRequest): Promise<CandleResponse> {
  const symbol = findSymbol(request.symbol);
  if (!symbol) throw new MarketError('bad_request', 'Unknown symbol');
  const provider = getProvider(symbol.source)!;
  if (!providerUsable(provider)) throw new MarketError('not_configured', unusableReason(provider));

  const key = [symbol.id, symbol.code, request.timeframe.id, request.limit, request.before ?? 'latest'].join('|');
  return candleCache.get(key, ttlFor(request), () => loadFrom(provider, symbol.code, request));
}

const startCache = new TtlCache<number | null>(100);

/**
 * Where the broker's history for this timeframe begins (UNIX seconds), or null
 * when the broker cannot say. A broker may keep decades of daily bars but only
 * a few years of minute bars, so this is asked per timeframe.
 */
export async function getHistoryStart(symbolId: string, timeframe: Timeframe): Promise<number | null> {
  const symbol = findSymbol(symbolId);
  if (!symbol) throw new MarketError('bad_request', 'Unknown symbol');
  const provider = getProvider(symbol.source)!;
  if (!providerUsable(provider)) throw new MarketError('not_configured', unusableReason(provider));
  if (!provider.earliestBar) return null;
  const picked = pickInterval(provider.intervals, timeframe, requireTimeframe, timeframeSeconds);
  if (!picked) return null;
  const key = [symbol.id, symbol.code, picked.interval.code].join('|');
  return startCache.get(key, 60 * 60_000, async () => {
    try {
      return await provider.earliestBar!(symbol.code, picked.interval.code);
    } catch {
      return null;
    }
  });
}

/** Quotes for many symbols, asking each broker once for all of its own. */
export async function getQuotes(ids: string[]): Promise<Quote[]> {
  const results = new Map<string, Quote>();
  const symbols = ids.map((id) => ({ asked: id, market: findSymbol(id) })).filter((s) => s.market !== undefined);

  await Promise.all(
    PROVIDERS.map(async (provider) => {
      const list = symbols
        .filter((s) => s.market!.source === provider.id)
        .map((s) => ({ id: s.asked, code: s.market!.code }));
      if (!list.length) return;
      if (!providerUsable(provider)) {
        for (const { id } of list) results.set(id, unavailable(id, unusableReason(provider)));
        return;
      }
      const key = `${provider.id}|${list.map((s) => `${s.id}=${s.code}`).sort().join(',')}`;
      try {
        for (const quote of await quoteCache.get(key, 4_000, () => provider.fetchQuotes(list))) {
          results.set(quote.symbol, quote);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unavailable';
        for (const { id } of list) results.set(id, unavailable(id, message));
      }
    }),
  );
  return symbols.map((s) => results.get(s.asked) ?? unavailable(s.asked, 'No data'));
}

function unavailable(symbol: string, error: string): Quote {
  return { symbol, price: null, change: null, changePercent: null, bid: null, ask: null, source: null, error };
}
