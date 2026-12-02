# News providers: research notes

Gathered 1 December 2026 for the pair news feature. **Built 2 December 2026** (see "As built" at the end). Confirm limits and terms on the providers' own pages before launch; some points below come from third-party summaries.

## Marketaux (read from marketaux.com)

- `GET https://api.marketaux.com/v1/news/all`, key in `api_token`.
- Parameters: `symbols`, `search` (`+`, `|`, `-`, quotes), `entity_types`, `filter_entities`, `must_have_entities`, `language`, `limit`, `published_after`, `page`.
- Article fields: `uuid`, `title`, `description`, `snippet`, `url`, `image_url`, `language`, `published_at`, `source`, `entities[]` (`symbol`, `name`, `type`).
- Free plan: 100 requests a day, 3 articles per request. Terms about showing the articles to the public: **not read**.

## Finnhub

- `GET /api/v1/company-news?symbol=&from=&to=` and `GET /api/v1/news?category=general|forex|crypto|merger` on `https://finnhub.io`, key in `token` (or the `X-Finnhub-Token` header).
- Free tier, per a third-party summary only: about 60 calls a minute; company news for North American companies only, about one year back; meant for personal or development use, commercial use may need a paid licence. Official terms: **not read** (the pages did not load as text).

## Official feeds (RSS, no key)

- US Federal Reserve: `https://www.federalreserve.gov/feeds/press_all.xml`, `.../press_monetary.xml`, `.../speeches.xml`.
- European Central Bank: `https://www.ecb.europa.eu/rss/press.html`.
- Reuse terms: **not read**. The build machine cannot reach these hosts, so parsing can only be tested against local stand-ins.

## Paid

Benzinga, Quartr and Massive (formerly Polygon) offer news under their own plans and licences; not evaluated further.

## Design decided

1. Server-only provider layer in `src/lib/news/` (types, one file per provider, merge and de-duplicate by link, cache). Keys from server environment variables (`FINNHUB_API_KEY`, `MARKETAUX_API_TOKEN`), never `NEXT_PUBLIC_`. Respect the daily allowance with a long cache.
2. `GET /api/market/news?symbol=BROKER:KEY` returning items plus which sources are configured. Say plainly when none is.
3. UI: news card in `components/terminal/SymbolSummary.tsx` (latest headline, "More news"), list dialog (time, related symbols, headline, source), article view (breadcrumb, headline, time, source, related symbols with change, the summary the provider supplies, link to the original).
4. **Do not scrape or republish full articles.** Show only what the provider's reply contains and link out.
5. Hide news during bar replay (it would reveal the future).
6. Only `http(s)` links; render all provider text as text, never HTML.
7. Add the new hosts to `scripts/check-providers.mjs`, stand-ins to `tests/e2e/fixtureServer.mjs`, and variables to `.env.example`.

## As built (2 December 2026)

- Shared, framework-free code: `src/lib/news/feed.ts` (types, Finnhub, Marketaux and RSS/Atom parsers, per-market keywords, whole-word matching, merge and de-duplicate, `timeAgo`). Server: `src/lib/market/server/news.ts`; route `GET /api/market/news?symbol=`; client call `fetchNews`.
- Sources: Finnhub (`/news?category=forex|crypto|general`, `/company-news` for shares and funds), Marketaux (`search` or `symbols`, kept under 90 calls a day), Federal Reserve and ECB press feeds (no key; only for markets priced in USD or EUR). Tests also override each URL with `FINNHUB_API_URL`, `MARKETAUX_API_URL`, `FED_RSS_URL`, `ECB_RSS_URL`.
- Caching: Finnhub 5 min, Marketaux 30 min, feeds 15 min; a failed service is not retried for 5 min and its last good items are kept. Cache holds each service's unfiltered reply; the market filter runs after it.
- Simulated (Deriv synthetic) markets have no news. Crypto, commodities have no keyless source, so with no keys the panel says which key to add.
- UI: News tab in the right sidebar (`components/news/NewsPanel.tsx`), card under the watchlist (`NewsCard.tsx`), article view with breadcrumb, link to the publisher (new tab, `noopener`), source list. All provider text is rendered as text. Hidden during bar replay.
- Not done: change % beside related tickers (provider tickers do not map to the app's markets), BoE/BoJ feeds, a paywall-free full-article view (deliberately never scraped).
- **Tested only against local stand-ins.** No live Finnhub, Marketaux, Fed or ECB request has been made from the build machine.
