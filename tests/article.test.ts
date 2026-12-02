import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { extractArticle } from '@/lib/news/article';
import { getArticle, isPrivateAddress, resetArticles } from '@/lib/market/server/article';
import { getNews, resetNews } from '@/lib/market/server/news';
import { findSymbol } from '@/lib/market/symbols';

const para = (n: number) => `<p>Paragraph ${n}: the committee decided to keep the target range unchanged and will keep assessing incoming data and the balance of risks before any change.</p>`;
const page = (body: string) => `<!doctype html><html><head><title>Rates held</title></head><body><nav><a href="/">Home</a></nav>${body}<footer>Subscribe to our newsletter</footer></body></html>`;

describe('article extraction', () => {
  it('keeps the story as plain text blocks and drops page furniture and scripts', () => {
    const html = page(`<article><h1>Rates held</h1>${[1, 2, 3, 4, 5].map(para).join('')}<h2>What next</h2><ul><li>Data on Friday and a speech on Monday afternoon</li></ul><blockquote>“We are patient,” said the chair at the press conference.</blockquote><script>alert(1)</script><img src=x onerror=alert(2)></article>`);
    const article = extractArticle(html, 'https://news.example/a');
    expect(article).not.toBeNull();
    const text = article!.blocks.map((b) => b.text).join(' ');
    expect(text).toContain('Paragraph 5');
    expect(text).not.toMatch(/alert|newsletter|Home/);
    expect(article!.blocks.some((b) => b.type === 'h' && b.text === 'What next')).toBe(true);
    expect(article!.blocks.some((b) => b.type === 'li')).toBe(true);
    expect(article!.blocks.some((b) => b.type === 'quote')).toBe(true);
    // The headline is shown by the page itself, so it is not repeated in the body.
    expect(article!.blocks[0].text).toMatch(/^Paragraph 1/);
    // Text only: no markup survives to be rendered.
    expect(JSON.stringify(article)).not.toMatch(/<[a-z]/i);
  });

  it('returns null for a page with no readable article, such as a paywall stub', () => {
    expect(extractArticle(page('<article><h1>Rates held</h1><p>Subscribe to read this story.</p></article>'), 'https://news.example/a')).toBeNull();
    expect(extractArticle('', 'https://news.example/a')).toBeNull();
    expect(extractArticle('<html><body><div id="root"></div><script>render()</script></body></html>', 'https://news.example/a')).toBeNull();
  });
});

describe('address safety', () => {
  it('refuses private, loopback, link-local and metadata addresses', () => {
    for (const a of ['127.0.0.1', '10.1.2.3', '192.168.0.5', '172.16.0.1', '172.31.255.255', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd12::1', 'fe80::1', '::ffff:127.0.0.1']) {
      expect(isPrivateAddress(a), a).toBe(true);
    }
    for (const a of ['8.8.8.8', '172.32.0.1', '151.101.1.1', '2606:4700::1111']) expect(isPrivateAddress(a), a).toBe(false);
  });
});

describe('the reader endpoint logic', () => {
  let publisher: http.Server;
  let feed: http.Server;
  let hits = 0;
  beforeAll(async () => {
    publisher = http.createServer((req, res) => {
      hits += 1;
      if (req.url === '/story') return void res.writeHead(200, { 'Content-Type': 'text/html' }).end(page(`<article><h1>Rates held</h1>${[1, 2, 3, 4, 5].map(para).join('')}</article>`));
      if (req.url === '/wall') return void res.writeHead(403).end('no');
      if (req.url === '/stub') return void res.writeHead(200, { 'Content-Type': 'text/html' }).end(page('<p>Please subscribe to continue</p>'));
      if (req.url === '/hop') return void res.writeHead(302, { Location: '/story' }).end();
      if (req.url === '/file') return void res.writeHead(200, { 'Content-Type': 'application/pdf' }).end('%PDF');
      res.writeHead(404).end();
    });
    await new Promise<void>((resolve) => publisher.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(publisher.address() as AddressInfo).port}`;
    feed = http.createServer((_req, res) => {
      const now = Math.floor(Date.now() / 1000);
      const row = (id: number, path: string) => ({ id, datetime: now - id, headline: `EUR/USD story ${id}`, summary: 'EUR/USD summary', url: `${base}${path}`, source: 'Wire', image: '', related: '' });
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(['/story', '/wall', '/stub', '/hop', '/file', '/missing'].map((p, i) => row(i + 1, p))));
    });
    await new Promise<void>((resolve) => feed.listen(0, '127.0.0.1', resolve));
    process.env.FINNHUB_API_KEY = 'k';
    process.env.FINNHUB_API_URL = `http://127.0.0.1:${(feed.address() as AddressInfo).port}`;
    process.env.NEWS_ALLOW_PRIVATE = '1';
    // Without it a stand-in on this machine is refused, as it must be on a server.
  });
  afterAll(async () => {
    delete process.env.FINNHUB_API_KEY; delete process.env.FINNHUB_API_URL; delete process.env.NEWS_ALLOW_PRIVATE;
    await Promise.all([publisher, feed].map((s) => new Promise((r) => s.close(r))));
  });
  beforeEach(() => { resetNews(); resetArticles(); });

  const urls = async () => (await getNews(findSymbol('BINANCE:BTCUSDT') ? 'EURUSD' : 'EURUSD')).items.map((n) => n.url);

  it('reads a listed story and caches it', async () => {
    const list = await urls();
    const story = list.find((u) => u.endsWith('/story'))!;
    const first = await getArticle(story);
    expect(first.article?.blocks.length).toBeGreaterThan(4);
    const before = hits;
    await getArticle(story);
    expect(hits).toBe(before);
    // A redirect is followed.
    expect((await getArticle(list.find((u) => u.endsWith('/hop'))!)).article).not.toBeNull();
  });

  it('says why a page could not be read, instead of showing nothing', async () => {
    const list = await urls();
    expect(await getArticle(list.find((u) => u.endsWith('/wall'))!)).toMatchObject({ article: null, unreadable: 'blocked' });
    expect(await getArticle(list.find((u) => u.endsWith('/stub'))!)).toMatchObject({ article: null, unreadable: 'paywall' });
    expect(await getArticle(list.find((u) => u.endsWith('/file'))!)).toMatchObject({ article: null, unreadable: 'unreachable' });
    expect(await getArticle(list.find((u) => u.endsWith('/missing'))!)).toMatchObject({ article: null, unreadable: 'unreachable' });
  });

  it('reads only stories the news feeds listed', async () => {
    await urls();
    await expect(getArticle('http://127.0.0.1:1/secret')).rejects.toMatchObject({ code: 'bad_request' });
    await expect(getArticle('http://169.254.169.254/latest/meta-data')).rejects.toMatchObject({ code: 'bad_request' });
  });

  it('refuses a listed story that points at a private address when the test switch is off', async () => {
    const list = await urls();
    delete process.env.NEWS_ALLOW_PRIVATE;
    try {
      await expect(getArticle(list.find((u) => u.endsWith('/hop'))!)).rejects.toMatchObject({ code: 'forbidden' });
    } finally {
      process.env.NEWS_ALLOW_PRIVATE = '1';
    }
  });
});
