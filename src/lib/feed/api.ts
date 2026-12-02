import type { CalendarResponse } from '@/lib/calendar/feed';
import type { NewsResponse } from '@/lib/news/feed';
import type { MarketSymbol } from '@/lib/market/symbols';
import type { Category, CandleResponse, ProviderId, Quote } from '@/lib/market/types';
import { MarketError, type MarketErrorCode } from '@/lib/market/types';

export interface CandleQuery {
  symbol: string;
  timeframe: string;
  limit: number;
  before?: number;
  signal?: AbortSignal;
}

async function read<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) {
    const error = body?.error as { code?: MarketErrorCode; message?: string; retryAfter?: number } | undefined;
    throw new MarketError(error?.code ?? 'upstream', error?.message ?? `Request failed (${response.status})`, error?.retryAfter);
  }
  return body as T;
}

export async function fetchCandles(query: CandleQuery): Promise<CandleResponse> {
  const params = new URLSearchParams({ symbol: query.symbol, tf: query.timeframe, limit: String(query.limit) });
  if (query.before) params.set('before', String(query.before));
  return read(await fetch(`/api/market/candles?${params}`, { signal: query.signal }));
}

export async function fetchQuotes(symbols: string[]): Promise<Quote[]> {
  const params = new URLSearchParams({ symbols: symbols.join(',') });
  const body = await read<{ quotes: Quote[] }>(await fetch(`/api/market/quotes?${params}`));
  return body.quotes;
}

export interface ProviderStatus {
  providers: Array<{ id: ProviderId; label: string; requiresKey: boolean; configured: boolean; blocked: boolean; live: string }>;
}

export async function fetchProviderStatus(): Promise<ProviderStatus> {
  return read(await fetch('/api/market/status'));
}

export interface MarketSearch {
  markets: MarketSymbol[];
  sources: Array<{ id: ProviderId; usable: boolean; message?: string }>;
  total: number;
}

export async function searchBrokerMarkets(
  query: string, category: Category | 'all', source: ProviderId | 'all', signal?: AbortSignal,
): Promise<MarketSearch> {
  const params = new URLSearchParams({ q: query, category, source });
  return read(await fetch(`/api/market/search?${params}`, { signal }));
}

export async function fetchMarkets(ids: string[]): Promise<MarketSymbol[]> {
  const params = new URLSearchParams({ ids: ids.join(',') });
  const body = await read<{ markets: MarketSymbol[] }>(await fetch(`/api/market/markets?${params}`));
  return body.markets;
}

export async function fetchCalendar(signal?: AbortSignal): Promise<CalendarResponse> {
  return read(await fetch('/api/market/calendar', { signal }));
}

export async function fetchNews(symbol: string, signal?: AbortSignal): Promise<NewsResponse> {
  return read(await fetch(`/api/market/news?${new URLSearchParams({ symbol })}`, { signal }));
}

export interface ArticleResponse {
  url: string;
  article: { title: string; byline: string; blocks: { type: 'p' | 'h' | 'li' | 'quote'; text: string }[]; length: number } | null;
  unreadable?: 'paywall' | 'blocked' | 'not_article' | 'unreachable';
}

/** The text of a listed story, read by our server from the publisher's page. */
export async function fetchArticle(url: string, signal?: AbortSignal): Promise<ArticleResponse> {
  return read(await fetch(`/api/market/news/article?${new URLSearchParams({ url })}`, { signal }));
}
