import 'server-only';
import { extractArticle, type ArticleBody } from '@/lib/news/article';
import { MarketError } from '../types';
import { TtlCache } from './cache';
import { GuardedRequestError, guardedRequest, isPrivateAddress } from './netGuard';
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

export { isPrivateAddress };

/** Only the test suites set this, so they can read a stand-in publisher on this machine. Never set it on a deployment. */
const allowPrivate = () => env('NEWS_ALLOW_PRIVATE') === '1';

function assertWebAddress(url: URL) {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new MarketError('bad_request', 'Only web addresses can be read');
  if (url.username || url.password) throw new MarketError('bad_request', 'Addresses with credentials are not read');
}

async function download(start: string): Promise<{ html: string; url: string } | { status: number }> {
  let current = new URL(start);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    assertWebAddress(current);
    let response;
    try {
      response = await guardedRequest(current, {
        timeoutMs: 10_000,
        maxBytes: MAX_BYTES,
        allowPrivate: allowPrivate(),
        headers: { 'User-Agent': 'ChartingPips reader (+article view for a news story shown in the app)', Accept: 'text/html,application/xhtml+xml' },
        // A page that is not HTML, or a redirect, has no article to read.
        wantBody: (status, headers) => status >= 200 && status < 300 && /html|xml/i.test(String(headers['content-type'] ?? '')),
      });
    } catch (error) {
      if (error instanceof GuardedRequestError) {
        if (error.kind === 'blocked') throw new MarketError('forbidden', 'This address is not read');
        if (error.kind === 'unresolved') throw new MarketError('upstream', 'The publisher’s address could not be found');
      }
      throw new MarketError('upstream', 'The publisher could not be reached');
    }
    if (response.status >= 300 && response.status < 400) {
      const next = response.headers.location;
      if (!next) return { status: response.status };
      try {
        current = new URL(next, current);
      } catch {
        return { status: 502 };
      }
      continue;
    }
    if (response.status < 200 || response.status >= 300) return { status: response.status };
    if (!/html|xml/i.test(String(response.headers['content-type'] ?? ''))) return { status: 415 };
    return { html: response.body.toString('utf8'), url: current.toString() };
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
