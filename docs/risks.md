# Risks and limits

| Risk | Impact | Response |
|---|---|---|
| **Redistribution rights** | Free keys do not allow showing data to other users. Blocks public launch, community charts and embeds with live data | Keep personal deployments password protected; sign commercial licences before launch |
| **Forex data access** | Depends on Deriv's public websocket and the owner's Capital.com account. Either can change or refuse access | Run `check:providers`; two independent brokers; paid vendor if the product goes public |
| **Trading-capable API key** | A leaked Capital.com key and password could be used to trade | Demo key, server only, never committed, site password in production |
| **Calendar feed** | Unofficial dependency, rate limited, terms restrict automated use, no results for the current week. Past weeks come from the paid JBlanked API (1 request/s, credits, terms of the news sources) | Hourly cache, can be disabled; weeks fetched once and saved; licensed calendar before public use |
| **Live data reliability** | Free sources have no service guarantee; hosts may be region blocked or change endpoints | Status label, reconnect, choice of broker; a licensed vendor for production |
| **Forex has no central market** | Prices, highs, lows and volume differ between providers and from TradingView | Show the source; never mix sources in one series |
| **History depth** | Varies by vendor, asset and interval; limits backtests and replay | Show where history ends; store licensed history server side later |
| **Pine Script compatibility** | A full v6 implementation is very large and the language keeps changing | Own Pine-inspired language, grown incrementally with a published compatibility list. No compatibility claim until tested. |
| **Running user scripts** | Code execution and denial of service | Interpret an AST (never `eval`), inside a Worker with step, memory and time limits |
| **Backtest accuracy** | Bar data hides the order of intrabar moves | Orders fill on later bars under fixed, cautious rules; spread and slippage settings. Lower-timeframe fills are not built |
| **Server-side requests to user-supplied addresses** | Webhooks and the article reader make the server fetch addresses the user or a publisher controls: a way to reach the server's private network | `lib/market/server/netGuard.ts`: the address checked is the address connected to (no DNS rebinding), every spelling of an internal IPv4 and IPv6 address is refused, redirects are checked hop by hop, response size and time are capped. Tests in `tests/net-guard.test.ts` |
| **Alert email abuse** | An open email endpoint sends spam from the owner's verified sender | Sign-in required; email only to the account's confirmed address (or `ALERT_EMAIL_ALLOWED`); per-account limits keyed by a trusted client address |
| **Content-Security-Policy** | Pages keep `'unsafe-inline'` scripts because Next.js writes inline hydration scripts; a nonce policy would force every page to render per request | Production policy restricts connections, frames, forms and objects. The script worker's files carry a policy with no network (`connect-src 'none'`), so a user script cannot send data out. Revisit with nonces if shared or imported scripts are added |
| **Alerts need a server** | Alerts run only while a tab is open, and browser tabs sleep | Dedicated always-on worker; counts against provider limits |
| **Scaling** | In-memory cache and limits are per instance; SSE on serverless is time limited | Shared cache (Redis) and a streaming service before multi-user use |
| **Tick-stream futures licence** | Futures prices come from licensed CME Group distribution. The vendor's page states exchange fees (CME licence per professional user, OPRA for options) and that data reaching people outside your organisation needs a separate redistribution licence (from $2,500 a month plus a per-user fee, checked 2 December 2026). The free plan's prices are 15 minutes old | Served only behind `SITE_ACCESS_PASSWORD` like Capital.com; the status label says "15 min delayed" on the free plan; do not open to the public without a redistribution licence |
| **Tick-stream has no candles** | Only trades (and quotes). Bars are built here from trades: one-minute bars, longer ones from those; no daily or longer bars; history is only what the plan keeps (7 days free), and dense markets need several requests per screen | Documented limits; never fill missing minutes; daily and weekly futures charts are refused as unsupported |
| **Reading full articles** | Showing a publisher's whole story inside the app copies text that belongs to the publisher (copyright, and many publishers' terms forbid it); paywalled pages cannot be read | Done at the owner's request. The reader fetches only stories our own news feeds listed, shows plain text with the publisher and service named, caches for 30 minutes, and falls back to the service's summary with a link when a page is paywalled or blocked. Central-bank releases (Fed, ECB) are the safest to show; check each publisher's terms before a public launch, and be ready to remove the reader for any publisher that objects |
| **Branding** | The brief asks for a TradingView replica | Match workflow, not identity: own name, colours and icons; no copied assets or code. Advanced Charts is not licensed for personal projects |

## Hosted service limits

Supabase's free plan lists 500 MB database, 50,000 monthly active users, and pauses projects after a week without activity (<https://supabase.com/pricing>).

