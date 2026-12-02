import 'server-only';
import {
  mentions, mergeNews, newsTopic, NEWS_SOURCES, parseFeed, parseFinnhub, parseMarketaux,
  type NewsItem, type NewsProviderId, type NewsResponse, type NewsSourceState, type NewsTopic,
} from '@/lib/news/feed';
import { findSymbol } from '../symbols';
import { MarketError } from '../types';

/** How long each service's answer is reused. Marketaux's free plan allows 100 calls a day. */
const FRESH_MS: Record<NewsProviderId, number> = { finnhub: 5 * 60_000, marketaux: 30 * 60_000, fed: 15 * 60_000, ecb: 15 * 60_000 };
const RETRY_MS = 5 * 60_000;
const MARKETAUX_DAILY = 90;

interface Saved { items: NewsItem[]; at: number }
const saved = new Map<string, Saved>();
const pending = new Map<string, Promise<NewsItem[]>>();
const failed = new Map<string, { message: string; until: number }>();
let usage = { day: '', calls: 0 };

const env = (name: string) => process.env[name]?.trim() || '';

async function download(provider: NewsProviderId, url: string, init: RequestInit = {}): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init, cache: 'no-store', signal: AbortSignal.timeout(12_000),
      headers: { 'User-Agent': 'ChartingPips news', ...init.headers },
    });
  } catch {
    // The address is left out: Marketaux carries its token in the query.
    throw new MarketError('upstream', `${NEWS_SOURCES[provider].name} was unreachable`);
  }
  if (response.status === 429) throw new MarketError('rate_limited', `${NEWS_SOURCES[provider].name} asked to slow down`, 300);
  if (response.status === 401 || response.status === 403) {
    throw new MarketError('forbidden', `${NEWS_SOURCES[provider].name} rejected the key or this request is not on its plan`);
  }
  if (!response.ok) throw new MarketError('upstream', `${NEWS_SOURCES[provider].name} returned HTTP ${response.status}`);
  return response;
}

const day = (now: number) => new Date(now).toISOString().slice(0, 10);

function finnhubRequest(topic: NewsTopic, now: number): string {
  const base = env('FINNHUB_API_URL') || 'https://finnhub.io/api/v1';
  if (topic.stock) {
    const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
    return `${base}/company-news?${new URLSearchParams({ symbol: topic.stock, from: iso(now - 7 * 86_400_000), to: iso(now) })}`;
  }
  return `${base}/news?${new URLSearchParams({ category: topic.finnhubCategory })}`;
}

async function loadFinnhub(topic: NewsTopic, now: number): Promise<NewsItem[]> {
  const response = await download('finnhub', finnhubRequest(topic, now), { headers: { 'X-Finnhub-Token': env('FINNHUB_API_KEY') } });
  // Kept whole: a category feed is shared by every market in it, and each filters its own copy.
  return parseFinnhub(await response.json().catch(() => null));
}

async function loadMarketaux(topic: NewsTopic, now: number): Promise<NewsItem[]> {
  if (usage.day !== day(now)) usage = { day: day(now), calls: 0 };
  if (usage.calls >= MARKETAUX_DAILY) throw new MarketError('rate_limited', 'Marketaux’s daily allowance is used up', 3600);
  usage.calls += 1;
  const params = new URLSearchParams({ api_token: env('MARKETAUX_API_TOKEN'), language: 'en', limit: '50' });
  if (topic.stock) params.set('symbols', topic.stock);
  else {
    const quoted = topic.keywords.filter((w) => !/^[a-z]{6}$/.test(w) && !w.includes('/')).slice(0, 6);
    params.set('search', quoted.map((w) => (w.includes(' ') ? `"${w}"` : w)).join(' | '));
  }
  const response = await download('marketaux', `${env('MARKETAUX_API_URL') || 'https://api.marketaux.com/v1'}/news/all?${params}`);
  return parseMarketaux(await response.json().catch(() => null));
}

const FEEDS: Record<'fed' | 'ecb', { currency: string; url: () => string }> = {
  fed: { currency: 'USD', url: () => env('FED_RSS_URL') || 'https://www.federalreserve.gov/feeds/press_all.xml' },
  ecb: { currency: 'EUR', url: () => env('ECB_RSS_URL') || 'https://www.ecb.europa.eu/rss/press.html' },
};

async function loadFeed(provider: 'fed' | 'ecb'): Promise<NewsItem[]> {
  const response = await download(provider, FEEDS[provider].url(), { headers: { Accept: 'application/rss+xml, application/xml, text/xml' } });
  return parseFeed(await response.text(), provider);
}

/** One service's items, reused while fresh and kept when a refresh fails. */
async function cached(key: string, provider: NewsProviderId, now: number, load: () => Promise<NewsItem[]>): Promise<{ items: NewsItem[]; error?: string }> {
  const have = saved.get(key);
  if (have && now - have.at < FRESH_MS[provider]) return { items: have.items };
  const block = failed.get(key);
  if (block && now < block.until) return { items: have?.items ?? [], error: block.message };
  let run = pending.get(key);
  if (!run) {
    run = load().then((items) => {
      if (saved.size > 300) saved.clear();
      saved.set(key, { items, at: now });
      failed.delete(key);
      return items;
    }).finally(() => pending.delete(key));
    pending.set(key, run);
  }
  try {
    return { items: await run };
  } catch (error) {
    const message = error instanceof MarketError ? error.message : `${NEWS_SOURCES[provider].name} failed`;
    const wait = error instanceof MarketError && error.retryAfter ? error.retryAfter * 1000 : RETRY_MS;
    failed.set(key, { message, until: now + wait });
    return { items: have?.items ?? [], error: message };
  }
}

/** News about one market from every service that is set up and covers it. */
export async function getNews(symbol: string, now = Date.now()): Promise<NewsResponse> {
  if (env('DISABLE_NEWS') === '1') throw new MarketError('not_configured', 'News is switched off on this server');
  const market = findSymbol(symbol);
  if (!market) throw new MarketError('bad_request', 'Unknown symbol');
  const topic = newsTopic(market);
  const sources: NewsSourceState[] = [];
  const lists: NewsItem[][] = [];

  const run = async (
    id: NewsProviderId, configured: boolean, applies: boolean, key: string, load: () => Promise<NewsItem[]>, keep?: (n: NewsItem) => boolean,
  ) => {
    const name = NEWS_SOURCES[id].name;
    if (!configured) return sources.push({ id, name, state: 'not_configured', count: 0 });
    if (!applies) return sources.push({ id, name, state: 'skipped', count: 0 });
    const { items, error } = await cached(key, id, now, load);
    const shown = keep ? items.filter(keep) : items;
    lists.push(shown);
    sources.push({ id, name, state: error && !shown.length ? 'error' : 'ok', ...(error ? { message: error } : {}), count: shown.length });
  };

  const stockKey = topic.stock ? `stock:${topic.stock}` : '';
  const finnhubKey = `finnhub|${stockKey || topic.finnhubCategory}`;
  const keywordKey = topic.keywords.join(',');
  const central = (id: 'fed' | 'ecb') => (n: NewsItem) => !topic.none && n.provider === id;
  await Promise.all([
    run('finnhub', Boolean(env('FINNHUB_API_KEY')), !topic.none, finnhubKey, () => loadFinnhub(topic, now),
      // A category feed is shared by every market, so it is filtered again per market.
      topic.stock ? undefined : (n) => mentions(n, topic.keywords)),
    run('marketaux', Boolean(env('MARKETAUX_API_TOKEN')), !topic.none, `marketaux|${stockKey || keywordKey}`, () => loadMarketaux(topic, now)),
    // The central banks' own releases need no key; they matter to markets priced in their currency.
    ...(['fed', 'ecb'] as const).map((id) =>
      run(id, true, topic.currencies.includes(FEEDS[id].currency), `${id}|all`, () => loadFeed(id), central(id))),
  ]);

  const order: NewsProviderId[] = ['finnhub', 'marketaux', 'fed', 'ecb'];
  sources.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  return { items: mergeNews(lists, 60, now), sources, fetchedAt: now };
}

/** True when one of the stories this server has listed lives at this address. */
export function isKnownNewsUrl(url: string): boolean {
  for (const { items } of saved.values()) if (items.some((n) => n.url === url)) return true;
  return false;
}

export function resetNews() {
  saved.clear();
  pending.clear();
  failed.clear();
  usage = { day: '', calls: 0 };
}
