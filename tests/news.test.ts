import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getNews, resetNews } from '@/lib/market/server/news';
import { findSymbol } from '@/lib/market/symbols';
import {
  cleanText, mentions, mergeNews, newsTopic, parseFeed, parseFinnhub, parseMarketaux, safeUrl, timeAgo, type NewsItem,
} from '@/lib/news/feed';

const NOW = Date.UTC(2026, 11, 1, 12, 0, 0);
const EUR = findSymbol('EURUSD')?.id ?? '';
const BTC = findSymbol('BTCUSD')?.id ?? '';
const sample = (patch: Partial<NewsItem>): NewsItem => ({
  id: 'x', time: NOW - 60_000, headline: 'Headline', summary: '', url: 'https://example.com/a', source: 'S', provider: 'finnhub', related: [], ...patch,
});

describe('reading provider replies', () => {
  it('reads Finnhub rows and drops incomplete or unsafe ones', () => {
    const items = parseFinnhub([
      { id: 7, datetime: NOW / 1000, headline: 'Euro &amp; dollar <b>slip</b>', summary: 'Body', url: 'https://x.test/1', source: 'Reuters', image: 'https://x.test/i.png', related: 'AAPL,msft' },
      { id: 8, datetime: NOW / 1000, headline: 'Bad link', url: 'javascript:alert(1)' },
      { id: 9, datetime: 'soon', headline: 'No time', url: 'https://x.test/2' },
      null,
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ headline: 'Euro & dollar slip', source: 'Reuters', provider: 'finnhub', related: ['AAPL', 'MSFT'], time: NOW });
    expect(parseFinnhub({ error: 'x' })).toEqual([]);
  });

  it('reads Marketaux articles and their entities', () => {
    const [a] = parseMarketaux({ data: [{ uuid: 'u1', title: 'Gold rises', description: 'Safe haven demand', url: 'https://m.test/g', image_url: 'ftp://nope', published_at: '2026-12-01T10:00:00.000000Z', source: 'm.test', entities: [{ symbol: 'GLD' }] }] });
    expect(a).toMatchObject({ id: 'marketaux:u1', headline: 'Gold rises', summary: 'Safe haven demand', related: ['GLD'], source: 'm.test' });
    expect(a.image).toBeUndefined();
    expect(parseMarketaux(null)).toEqual([]);
  });

  it('reads RSS and Atom without a library', () => {
    const rss = `<rss><channel><item><title><![CDATA[Fed issues FOMC statement]]></title><link>https://fed.test/a</link>
      <description>&lt;p&gt;Rates &amp;amp; outlook&lt;/p&gt;</description><pubDate>Tue, 01 Dec 2026 11:00:00 GMT</pubDate></item>
      <item><title>No date</title><link>https://fed.test/b</link></item></channel></rss>`;
    const items = parseFeed(rss, 'fed');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ headline: 'Fed issues FOMC statement', summary: 'Rates & outlook', url: 'https://fed.test/a', provider: 'fed' });
    const atom = parseFeed('<feed><entry><title>ECB note</title><link href="https://ecb.test/x?a=1&amp;b=2"/><updated>2026-12-01T09:00:00Z</updated><summary>S</summary></entry></feed>', 'ecb');
    expect(atom[0].url).toBe('https://ecb.test/x?a=1&b=2');
    expect(parseFeed(42, 'ecb')).toEqual([]);
  });

  it('keeps only web links and plain text', () => {
    expect(safeUrl('https://a.test/x')).toBe('https://a.test/x');
    expect(safeUrl('data:text/html,hi')).toBeNull();
    expect(safeUrl('not a url')).toBeNull();
    // Tags, written or escaped, never survive; what is left is shown as text.
    expect(cleanText('<script>alert(1)</script>Hi &#x1F600; &lt;b&gt;', 50)).toBe('alert(1) Hi 😀');
    expect(cleanText('x'.repeat(30), 10)).toHaveLength(10);
  });
});

describe('finding the news about a market', () => {
  it('builds keywords from the pair, metal, coin and index', () => {
    const eur = newsTopic(findSymbol('EURUSD') ?? { ticker: 'EURUSD', name: 'EUR/USD', category: 'forex' });
    expect(eur.currencies).toEqual(['EUR', 'USD']);
    expect(eur.keywords).toEqual(expect.arrayContaining(['eurusd', 'eur/usd', 'ecb', 'fed']));
    const gold = newsTopic({ ticker: 'XAUUSD', name: 'Gold', category: 'metals' });
    expect(gold.keywords).toContain('gold');
    expect(newsTopic({ ticker: 'BTCUSD', name: 'Bitcoin', category: 'crypto' })).toMatchObject({ finnhubCategory: 'crypto', currencies: [] });
    expect(newsTopic({ ticker: 'US30', name: 'Wall Street 30', category: 'indices' }).keywords).toContain('dow jones');
    expect(newsTopic({ ticker: 'AAPL', name: 'Apple Inc', category: 'stocks' }).stock).toBe('AAPL');
    expect(newsTopic({ ticker: '1HZ10V', name: 'Volatility 10', category: 'synthetics' }).none).toBe(true);
  });

  it('matches whole words only', () => {
    const keys = ['fed', 'gold'];
    expect(mentions({ headline: 'Fed holds rates', summary: '' }, keys)).toBe(true);
    expect(mentions({ headline: 'Federated Hermes grows', summary: '' }, keys)).toBe(false);
    expect(mentions({ headline: 'Markets', summary: 'Gold, up 1%' }, keys)).toBe(true);
    expect(mentions({ headline: 'Anything', summary: '' }, [])).toBe(false);
  });
});

describe('merging', () => {
  it('sorts newest first, drops copies and future dates', () => {
    const merged = mergeNews([
      [sample({ id: 'a', time: NOW - 3000, url: 'https://e.test/1?utm=1' }), sample({ id: 'b', time: NOW - 1000, url: 'https://e.test/2', headline: 'Other story' })],
      [sample({ id: 'c', time: NOW - 2000, url: 'https://e.test/1/' }), sample({ id: 'd', time: NOW - 500, url: 'https://e.test/3', headline: 'other   STORY!' }), sample({ id: 'e', time: NOW + 3 * 3_600_000, url: 'https://e.test/4', headline: 'Future' })],
    ], 10, NOW);
    expect(merged.map((m) => m.id)).toEqual(['d', 'c']);
  });

  it('formats ages', () => {
    expect(timeAgo(NOW - 20_000, NOW)).toBe('just now');
    expect(timeAgo(NOW - 5 * 60_000, NOW)).toBe('5 min ago');
    expect(timeAgo(NOW - 3 * 3_600_000, NOW)).toBe('3 h ago');
    expect(timeAgo(NOW - 2 * 86_400_000, NOW)).toBe('2 d ago');
  });
});

describe('the news service', () => {
  const calls: string[] = [];
  const reply = (body: string, status = 200) => new Response(body, { status });
  beforeEach(() => {
    resetNews();
    calls.length = 0;
    vi.stubEnv('FINNHUB_API_KEY', '');
    vi.stubEnv('MARKETAUX_API_TOKEN', '');
    vi.stubEnv('DISABLE_NEWS', '');
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`${url} ${JSON.stringify(init?.headers ?? {})}`);
      if (url.includes('federalreserve')) return reply(`<rss><channel><item><title>Fed statement</title><link>https://fed.test/1</link><pubDate>${new Date(NOW - 60_000).toUTCString()}</pubDate></item></channel></rss>`);
      if (url.includes('ecb.europa')) return reply('<rss><channel></channel></rss>');
      if (url.includes('finnhub')) return reply(JSON.stringify([
        { id: 1, datetime: (NOW - 120_000) / 1000, headline: 'EUR/USD steadies before ECB', summary: '', url: 'https://f.test/1', source: 'Reuters' },
        { id: 2, datetime: (NOW - 90_000) / 1000, headline: 'Oil jumps', summary: '', url: 'https://f.test/2', source: 'Reuters' },
      ]));
      if (url.includes('marketaux')) return reply('{}', 402);
      return reply('', 404);
    }));
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it('uses only the keyless central bank feeds when nothing is configured', async () => {
    const news = await getNews(EUR, NOW);
    expect(news.items.map((i) => i.provider)).toEqual(['fed']);
    expect(news.sources.find((s) => s.id === 'finnhub')?.state).toBe('not_configured');
    expect(news.sources.find((s) => s.id === 'ecb')).toMatchObject({ state: 'ok', count: 0 });
    // A bitcoin market has no central bank feed, so nothing is asked.
    calls.length = 0;
    const btc = await getNews(BTC, NOW);
    expect(btc.items).toEqual([]);
    expect(btc.sources.filter((s) => s.state === 'skipped').map((s) => s.id)).toEqual(['fed', 'ecb']);
    expect(calls).toEqual([]);
  });

  it('filters a category feed to the market, sends the key in a header and reuses the answer', async () => {
    vi.stubEnv('FINNHUB_API_KEY', 'secret-key');
    const first = await getNews(EUR, NOW);
    expect(first.items.map((i) => i.id)).toEqual(['fed:https://fed.test/1', 'finnhub:1']);
    expect(first.items.some((i) => i.headline === 'Oil jumps')).toBe(false);
    const finnhub = calls.filter((c) => c.includes('finnhub'));
    expect(finnhub).toHaveLength(1);
    expect(finnhub[0]).toContain('category=forex');
    expect(finnhub[0]).not.toContain('secret-key=');
    expect(finnhub[0].split(' ')[0]).not.toContain('secret-key');
    expect(finnhub[0]).toContain('X-Finnhub-Token');
    await getNews(EUR, NOW + 60_000);
    expect(calls.filter((c) => c.includes('finnhub'))).toHaveLength(1);
  });

  it('shares one category feed between markets without mixing their stories', async () => {
    vi.stubEnv('FINNHUB_API_KEY', 'secret-key');
    const oil = findSymbol('USOIL')?.id ?? '';
    const first = await getNews(oil, NOW);
    expect(first.items.map((i) => i.headline)).toEqual(['Oil jumps']);
    const second = await getNews(EUR, NOW);
    expect(second.items.map((i) => i.headline)).toContain('EUR/USD steadies before ECB');
    expect(second.items.map((i) => i.headline)).not.toContain('Oil jumps');
  });

  it('reports a service that fails without hiding the others, and never leaks the token', async () => {
    vi.stubEnv('MARKETAUX_API_TOKEN', 'token-123');
    const news = await getNews(EUR, NOW);
    const marketaux = news.sources.find((s) => s.id === 'marketaux');
    expect(marketaux).toMatchObject({ state: 'error' });
    expect(JSON.stringify(news)).not.toContain('token-123');
    expect(news.items).toHaveLength(1);
  });

  it('can be switched off and rejects unknown markets', async () => {
    await expect(getNews('NOPE:NOTHING', NOW)).rejects.toMatchObject({ code: 'bad_request' });
    vi.stubEnv('DISABLE_NEWS', '1');
    await expect(getNews(EUR, NOW)).rejects.toMatchObject({ code: 'not_configured' });
  });
});
