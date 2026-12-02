import type { Category } from '@/lib/market/types';

export type NewsProviderId = 'finnhub' | 'marketaux' | 'fed' | 'ecb';

export interface NewsItem {
  /** Stable across reads: the provider and its own id, or the link. */
  id: string;
  /** Milliseconds, UTC. */
  time: number;
  headline: string;
  /** What the provider supplies: a summary or snippet, never the full article. */
  summary: string;
  /** Where the article lives. Always http or https. */
  url: string;
  /** The publisher, as the provider names it. */
  source: string;
  provider: NewsProviderId;
  image?: string;
  /** Tickers the provider tied to the article. */
  related: string[];
}

export interface NewsSourceState {
  id: NewsProviderId;
  name: string;
  /** `not_configured` needs a key; `skipped` has nothing for this market. */
  state: 'ok' | 'not_configured' | 'error' | 'skipped';
  message?: string;
  count: number;
}

export interface NewsResponse {
  items: NewsItem[];
  sources: NewsSourceState[];
  fetchedAt: number;
}

export const NEWS_SOURCES: Record<NewsProviderId, { name: string; url: string }> = {
  finnhub: { name: 'Finnhub', url: 'https://finnhub.io' },
  marketaux: { name: 'Marketaux', url: 'https://www.marketaux.com' },
  fed: { name: 'Federal Reserve', url: 'https://www.federalreserve.gov/newsevents.htm' },
  ecb: { name: 'European Central Bank', url: 'https://www.ecb.europa.eu/press/html/index.en.html' },
};

const MAX_HEADLINE = 220;
const MAX_SUMMARY = 700;

/** Only web links are kept, so a feed cannot smuggle in a script or other scheme. */
export function safeUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’',
  ldquo: '“', rdquo: '”', hellip: '…', euro: '€', pound: '£', yen: '¥', copy: '©',
};

function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] === '#') {
      const code = body[1].toLowerCase() === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 8 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    }
    return ENTITIES[body.toLowerCase()] ?? whole;
  });
}

/** Plain text from a provider's field: tags and entities removed, spaces collapsed. */
export function cleanText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  const unwrapped = value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  const plain = decode(decode(unwrapped).replace(/<\/?[a-z][^>]*>/gi, ' ')).replace(/\s+/g, ' ').trim();
  return plain.length > max ? `${plain.slice(0, max - 1).trimEnd()}…` : plain;
}

const tickers = (value: unknown): string[] => {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
  return [...new Set(list.map((v) => String(v).trim().toUpperCase()).filter((v) => /^[A-Z0-9.:_-]{1,20}$/.test(v)))].slice(0, 6);
};

function item(provider: NewsProviderId, id: unknown, time: number, headline: string, summary: string, url: unknown, source: string, image: unknown, related: unknown): NewsItem[] {
  const link = safeUrl(url);
  if (!headline || !link || !Number.isFinite(time) || time <= 0) return [];
  const picture = safeUrl(image);
  return [{
    id: `${provider}:${String(id || link).slice(0, 200)}`,
    time, headline, summary, url: link, source: source || NEWS_SOURCES[provider].name, provider,
    ...(picture ? { image: picture } : {}), related: tickers(related),
  }];
}

type Row = Record<string, unknown> | null;

/** Finnhub `/news` and `/company-news`: a list, `datetime` in seconds. */
export function parseFinnhub(raw: unknown): NewsItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 200).flatMap((row: Row) => item(
    'finnhub', row?.id, Number(row?.datetime) * 1000, cleanText(row?.headline, MAX_HEADLINE), cleanText(row?.summary, MAX_SUMMARY),
    row?.url, cleanText(row?.source, 60), row?.image, row?.related,
  ));
}

/** Marketaux `/news/all`: `{ data: [...] }`. */
export function parseMarketaux(raw: unknown): NewsItem[] {
  const rows = (raw as { data?: unknown } | null)?.data;
  if (!Array.isArray(rows)) return [];
  return rows.slice(0, 100).flatMap((row: Row) => item(
    'marketaux', row?.uuid, Date.parse(String(row?.published_at ?? '')), cleanText(row?.title, MAX_HEADLINE),
    cleanText(row?.description || row?.snippet, MAX_SUMMARY), row?.url, cleanText(row?.source, 60), row?.image_url,
    Array.isArray(row?.entities) ? (row.entities as Row[]).map((e) => e?.symbol) : [],
  ));
}

const part = (xml: string, name: string) =>
  new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(xml)?.[1] ?? '';

/** RSS 2.0 and Atom, read with no dependency. Anything incomplete is skipped. */
export function parseFeed(xml: unknown, provider: NewsProviderId): NewsItem[] {
  if (typeof xml !== 'string') return [];
  const entries = xml.slice(0, 2_000_000).match(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi) ?? [];
  return entries.slice(0, 100).flatMap((entry) => {
    const atom = /<link[^>]*\shref=["']([^"']+)["']/i.exec(entry)?.[1];
    const link = cleanText(part(entry, 'link'), 600) || (atom ? decode(atom) : cleanText(part(entry, 'guid'), 600));
    const date = part(entry, 'pubDate') || part(entry, 'dc:date') || part(entry, 'published') || part(entry, 'updated');
    return item(
      provider, link, Date.parse(cleanText(date, 60)), cleanText(part(entry, 'title'), MAX_HEADLINE),
      cleanText(part(entry, 'description') || part(entry, 'summary'), MAX_SUMMARY), link, NEWS_SOURCES[provider].name, undefined, [],
    );
  });
}

/** What to look for when finding news about a market. */
export interface NewsTopic {
  /** Lower-case phrases; an article matching any is about this market. */
  keywords: string[];
  /** Currencies whose central bank's own releases matter to it. */
  currencies: string[];
  /** The ticker a stock news service understands, for shares and funds. */
  stock?: string;
  finnhubCategory: 'forex' | 'crypto' | 'general';
  /** Simulated markets have no news. */
  none?: boolean;
}

const CURRENCY_WORDS: Record<string, string[]> = {
  USD: ['us dollar', 'dollar index', 'federal reserve', 'fed', 'fomc'],
  EUR: ['euro', 'eurozone', 'ecb', 'european central bank'],
  GBP: ['pound', 'sterling', 'bank of england', 'boe'],
  JPY: ['yen', 'bank of japan', 'boj'],
  CHF: ['swiss franc', 'snb', 'swiss national bank'],
  AUD: ['australian dollar', 'aussie', 'rba', 'reserve bank of australia'],
  CAD: ['canadian dollar', 'loonie', 'bank of canada'],
  NZD: ['new zealand dollar', 'kiwi', 'rbnz'],
  CNY: ['yuan', 'renminbi', 'pboc'],
};
const METALS: Record<string, string[]> = {
  XAU: ['gold', 'bullion'], XAG: ['silver'], XPT: ['platinum'], XPD: ['palladium'],
};
const COINS: Record<string, string[]> = {
  BTC: ['bitcoin', 'btc'], ETH: ['ethereum', 'ether', 'eth'], SOL: ['solana'], XRP: ['xrp', 'ripple'], ADA: ['cardano'],
  DOGE: ['dogecoin'], BNB: ['bnb', 'binance coin'], LTC: ['litecoin'], DOT: ['polkadot'], AVAX: ['avalanche'], LINK: ['chainlink'],
};
const INDICES: Array<[RegExp, string[]]> = [
  [/^(US30|DJI|DOW|WS30)/, ['dow jones', 'dow industrials', 'wall street']],
  [/^(NAS|US100|NDX|USTEC)/, ['nasdaq']],
  [/^(US500|SPX|SP500|SPY)/, ['s&p 500', 's&p500', 'wall street']],
  [/^(GER|DE|DAX)/, ['dax', 'german stocks']],
  [/^(UK100|FTSE)/, ['ftse', 'london stocks']],
  [/^(JP|NIKKEI|J225)/, ['nikkei', 'tokyo stocks']],
  [/^(FR|CAC)/, ['cac 40']],
  [/^(AUS|AU200|ASX)/, ['asx 200', 'australian shares']],
  [/^(HK|HSI)/, ['hang seng']],
];

const CURRENCY_CODES = Object.keys(CURRENCY_WORDS);
const unique = (list: string[]) => [...new Set(list.map((w) => w.toLowerCase()).filter(Boolean))];

/** Keywords for a market, from its ticker, kind and name. */
export function newsTopic(market: { ticker: string; name: string; category: Category; code?: string }): NewsTopic {
  const { ticker, name, category } = market;
  const upper = ticker.toUpperCase();
  const own = [upper, ...(upper.length === 6 ? [`${upper.slice(0, 3)}/${upper.slice(3)}`] : [])];
  if (category === 'synthetics') return { keywords: [], currencies: [], finnhubCategory: 'general', none: true };
  if (category === 'forex' || category === 'metals') {
    const base = upper.slice(0, 3);
    const quote = upper.slice(3, 6);
    const currencies = [base, quote].filter((c) => CURRENCY_CODES.includes(c));
    const words = [...(METALS[base] ?? []), ...currencies.flatMap((c) => CURRENCY_WORDS[c])];
    return { keywords: unique([...own, ...words]), currencies, finnhubCategory: 'forex' };
  }
  if (category === 'crypto') {
    const base = upper.replace(/(USDT|USDC|USD|EUR|BTC)$/, '') || upper;
    return { keywords: unique([...own, base, ...(COINS[base] ?? [name.split(/[\s/]/)[0]])]), currencies: [], finnhubCategory: 'crypto' };
  }
  if (category === 'indices') {
    const found = INDICES.find(([pattern]) => pattern.test(upper))?.[1] ?? [name.toLowerCase()];
    const currencies = /^(DE|GER|FR|EU|ES|NL|IT)/.test(upper) ? ['EUR'] : /^UK/.test(upper) ? ['GBP'] : /^J/.test(upper) ? ['JPY'] : ['USD'];
    return { keywords: unique([...own, ...found]), currencies, finnhubCategory: 'general' };
  }
  if (category === 'commodities') {
    const oil = /OIL|WTI|BRENT|CRUDE|USO|UKO/.test(upper);
    const gas = /GAS|NG/.test(upper);
    const words = oil ? ['crude', 'oil', 'wti', 'brent', 'opec'] : gas ? ['natural gas', 'lng'] : [name.toLowerCase()];
    return { keywords: unique([...own, ...words]), currencies: [], finnhubCategory: 'general' };
  }
  // Shares and funds: the ticker and the company's first words.
  const company = name.replace(/\b(inc|corp|corporation|ltd|plc|co|holdings|group|etf|trust)\b\.?/gi, '').trim().toLowerCase();
  return { keywords: unique([upper, company]), currencies: ['USD'], stock: market.code ?? upper, finnhubCategory: 'general' };
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whether an article's headline or summary mentions any of the keywords, as whole words. */
export function mentions(article: Pick<NewsItem, 'headline' | 'summary'>, keywords: string[]): boolean {
  if (!keywords.length) return false;
  const text = `${article.headline} ${article.summary}`.toLowerCase();
  return keywords.some((word) => new RegExp(`(^|[^a-z0-9])${escape(word)}([^a-z0-9]|$)`).test(text));
}

const normal = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Newest first, one copy of each story, nothing dated in the future. */
export function mergeNews(lists: NewsItem[][], limit = 60, now = Date.now()): NewsItem[] {
  const seen = new Set<string>();
  const out: NewsItem[] = [];
  const all = lists.flat().filter((n) => n.time <= now + 3_600_000).sort((a, b) => b.time - a.time);
  for (const news of all) {
    const keys = [news.url.replace(/[?#].*$/, '').replace(/\/$/, '').toLowerCase(), normal(news.headline)];
    if (keys.some((k) => seen.has(k))) continue;
    keys.forEach((k) => seen.add(k));
    out.push(news);
    if (out.length >= limit) break;
  }
  return out;
}

/** "5 min ago", "3 h ago", or the date for older stories. */
export function timeAgo(time: number, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - time) / 1000));
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)} h ago`;
  if (seconds < 7 * 86_400) return `${Math.floor(seconds / 86_400)} d ago`;
  return new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
