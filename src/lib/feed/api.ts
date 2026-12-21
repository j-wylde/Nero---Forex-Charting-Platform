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

/** Longest a history request may take before the chart reports it and retries. */
export const CANDLE_TIMEOUT_MS = 25_000;

export async function fetchCandles(query: CandleQuery): Promise<CandleResponse> {
  const params = new URLSearchParams({ symbol: query.symbol, tf: query.timeframe, limit: String(query.limit) });
  if (query.before) params.set('before', String(query.before));
  // Without a limit a stalled request (a server waking up, a weak mobile link)
  // would leave the chart on "Connecting" with nothing said and nothing retried.
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, CANDLE_TIMEOUT_MS);
  const forward = () => controller.abort();
  if (query.signal?.aborted) controller.abort();
  else query.signal?.addEventListener('abort', forward, { once: true });
  try {
    return await read<CandleResponse>(await fetch(`/api/market/candles?${params}`, { signal: controller.signal }));
  } catch (error) {
    if (timedOut) throw new MarketError('upstream', 'The server did not answer in time. Trying again.');
    throw error;
  } finally {
    clearTimeout(timer);
    query.signal?.removeEventListener('abort', forward);
  }
}

/** Where the broker's history for this timeframe starts (UNIX seconds), or null when unknown. */
export async function fetchHistoryStart(symbol: string, timeframe: string): Promise<number | null> {
  const params = new URLSearchParams({ symbol, tf: timeframe });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CANDLE_TIMEOUT_MS);
  try {
    const body = await read<{ earliest: number | null }>(
      await fetch(`/api/market/history-start?${params}`, { signal: controller.signal }),
    );
    return typeof body.earliest === 'number' ? body.earliest : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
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

/** Saved events around one UTC day ("2026-03-02"), for replay. */
export async function fetchCalendarDay(day: string, signal?: AbortSignal): Promise<CalendarResponse> {
  return read(await fetch(`/api/market/calendar?${new URLSearchParams({ day })}`, { signal }));
}

export interface CalendarImportResult {
  events: number; skipped: number; from: string; to: string; months: number; zone: string;
  zoneSource: 'given' | 'detected' | 'assumed'; zoneNote?: string; withoutClock: number;
}

/** Sends a calendar CSV to the server, which saves it as the history the replay calendar reads. */
export async function importCalendarCsv(file: File, timeZone: string): Promise<CalendarImportResult> {
  const params = timeZone ? `?${new URLSearchParams({ timeZone })}` : '';
  return read(await fetch(`/api/market/calendar/import${params}`, { method: 'POST', headers: { 'Content-Type': 'text/csv' }, body: file }));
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
