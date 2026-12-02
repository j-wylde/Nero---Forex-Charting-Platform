import 'server-only';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { extractArticle, type ArticleBody } from '@/lib/news/article';
import { MarketError } from '../types';
import { TtlCache } from './cache';
import { isKnownNewsUrl } from './news';

/** What the reader returns: the article text, or why it could not be read here. */
export interface ArticleResult {
  url: string;
  /** Null when the page could not be read; the reason is in `unreadable`. */
  article: ArticleBody | null;
  unreadable?: 'paywall' | 'blocked' | 'not_article' | 'unreachable';
}

const MAX_BYTES = 2_000_000;
const MAX_REDIRECTS = 4;
const cache = new TtlCache<ArticleResult>(200);

const env = (name: string) => process.env[name]?.trim() || '';

/** True for addresses a server must never be pointed at: loopback, private, link-local, metadata. */
export function isPrivateAddress(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  const ip = mapped ? mapped[1] : address;
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const lower = ip.toLowerCase();
  return lower === '::' || lower === '::1' || /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower);
}

/** Only the test suites set this, so they can read a stand-in publisher on this machine. Never set it on a deployment. */
const allowPrivate = () => env('NEWS_ALLOW_PRIVATE') === '1';

async function assertPublic(url: URL) {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new MarketError('bad_request', 'Only web addresses can be read');
  if (url.username || url.password) throw new MarketError('bad_request', 'Addresses with credentials are not read');
  if (allowPrivate()) return;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (!addresses.length) throw new MarketError('upstream', 'The publisher’s address could not be found');
  if (addresses.some((a) => isPrivateAddress(a.address))) throw new MarketError('forbidden', 'This address is not read');
}

async function download(start: string): Promise<{ html: string; url: string } | { status: number }> {
  let current = new URL(start);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    await assertPublic(current);
    let response: Response;
    try {
      response = await fetch(current, {
        redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(10_000),
        headers: { 'User-Agent': 'ChartingPips reader (+article view for a news story shown in the app)', Accept: 'text/html,application/xhtml+xml' },
      });
    } catch {
      throw new MarketError('upstream', 'The publisher could not be reached');
    }
    if (response.status >= 300 && response.status < 400) {
      const next = response.headers.get('location');
      if (!next) return { status: response.status };
      current = new URL(next, current);
      continue;
    }
    if (!response.ok) return { status: response.status };
    if (!/html|xml/i.test(response.headers.get('content-type') ?? '')) return { status: 415 };
    // Read at most MAX_BYTES: a page larger than that is not an article worth reading here.
    const reader = response.body?.getReader();
    if (!reader) return { status: 502 };
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (size < MAX_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.byteLength;
    }
    void reader.cancel().catch(() => undefined);
    return { html: Buffer.concat(chunks).toString('utf8'), url: current.toString() };
  }
  throw new MarketError('upstream', 'The publisher redirected too many times');
}

/** The text of a story we listed, read from the publisher's page. Only addresses our own news feeds returned are read. */
export async function getArticle(url: string): Promise<ArticleResult> {
  if (!isKnownNewsUrl(url)) throw new MarketError('bad_request', 'That story is not in the news feed');
  return cache.get(url, 30 * 60_000, async () => {
    const page = await download(url);
    if ('status' in page) {
      return { url, article: null, unreadable: page.status === 401 || page.status === 402 || page.status === 403 || page.status === 429 ? 'blocked' : 'unreachable' } satisfies ArticleResult;
    }
    const article = extractArticle(page.html, page.url);
    if (!article) {
      const gated = /subscribe|subscription|sign in|log in|paywall/i.test(page.html.slice(0, 200_000));
      return { url, article: null, unreadable: gated ? 'paywall' : 'not_article' } satisfies ArticleResult;
    }
    return { url, article };
  });
}

/** Forgets read articles. Used by tests. */
export function resetArticles() {
  cache.clear();
}
