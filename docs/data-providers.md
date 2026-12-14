# Market data providers

Binance checked 26 November 2026, Deriv 28 November, Capital.com and the calendar feed 29 November. Limits and terms change; confirm them before relying on them. This is not legal advice.

## Integrated

Each broker's listing of a market is its own symbol (`DERIV:EURUSD`, `CAPITAL:EURUSD`). You choose which one to open, and a chart never switches broker or mixes two in one series.

| | Binance (market-data hosts) | Deriv public websocket | Capital.com Open API |
|---|---|---|---|
| Built-in listings | 12 crypto | 41: forex pairs, metals, index contracts, BTC, ETH | 99 mapped (forex, metals, indices, commodities, crypto, shares, ETFs) |
| More markets | Not read | `active_symbols` | Market list from your account |
| Access | No key | No key | Account with two-factor sign-in, API key, your email and the key's password |
| Live | WebSocket from the browser | WebSocket from the browser | WebSocket held by the server, relayed to the browser; up to 40 instruments per connection |
| History | `klines`, 1,000 per request here | `ticks_history`, intervals up to 1 day | `/api/v1/prices`, up to 1,000 per request, minute to week |
| Limits | Weight-based; 429 then 418 bans if ignored | About 220 requests/min per IP; history older than 60 days about 30/min | 10 requests/s; sign-in 1/s; session ends after 10 minutes idle |
| Bid/ask | Yes | Yes (from ticks) | Yes (candles use the bid) |
| Volume | Yes | **None** | As Capital.com reports it |
| Seconds charts | From 1 s | No | No |
| Showing data to others | Treat as non-commercial | Restricted | Not allowed |

## Capital.com

- **Your key can place trades.** I found no read-only key. This app only calls sign-in, market list and price endpoints, but the key itself is not limited. Use a demo account's key, keep it in `.env.local`, and never prefix it `NEXT_PUBLIC_`.
- The key and password are read only by the server. They are not sent to the browser.
- Terms: one Capital.com entity's terms (document `CCSV T Cs V20`) say market data is confidential and not to be redistributed, that bid and offer prices are for your own trading only, and that automated programs need the company's permission under clause 8.25.8. Your account may fall under a different entity. Read yours, and ask Capital.com if unsure. The app disables Capital.com in production unless `SITE_ACCESS_PASSWORD` is set.
- **Not yet run against the live service.** Requests and stream messages follow the published documentation and are tested against a local stand-in. `npm run check:providers` shows what your account actually returns, including history depth and which built-in codes exist.
- Daily bars are dated by trading day: a bar that opens the evening before belongs to the next date.

## Deriv

- `ticks_history` stops at daily candles. The server builds weekly (Monday 00:00 UTC), monthly, 3-month and yearly bars from daily ones, and the browser rolls the live candle into the newest bar.
- **History depth:** weekly and longer charts now request the whole daily history. Charts observed on 29 November showed about a year. That looks like a limit on Deriv's side, but it is not confirmed. The chart says where Deriv's history starts and offers the same market on Capital.com. `check:providers` reports the oldest daily bar Deriv returns.
- Verified on 28 November (owner's machine): EUR/USD hourly and daily candles, and 41 of the app's codes in `active_symbols`. The live stream could not be tested because the market was closed.
- Terms: the API user terms for business partners prohibit storing data from the feed, limit caching to 24 hours and prohibit sublicensing. The app keeps market data only in short-lived memory.
- Deriv does not list 21 of the 46 forex pairs: CADCHF, CADJPY, CHFJPY, NZDCAD, NZDCHF, USDCNH, USDCZK, USDDKK, USDHKD, USDHUF, USDNOK, USDSEK, USDSGD, USDTHB, USDTRY, USDZAR, EURNOK, EURPLN, EURSEK, EURTRY and GBPZAR. Index prices are Deriv's own OTC contracts.

## Binance

`BTCUSD` is really `BTCUSDT`; the chart says so. The Binance Vision *Dataset* Terms (26 August 2026) apply CC BY-NC-SA 4.0 and exclude commercial use. They are written for downloadable datasets; whether they also govern the live public API is unclear, so get written confirmation before any commercial use. Some server regions receive HTTP 451.

## Economic calendar

- Source: Forex Factory's weekly export, `https://nfs.faireconomy.media/ff_calendar_thisweek.json`. No key.
- Gives title, currency, time, impact, forecast and previous for the current week. **No actual results.**
- Reported limit of about 2 downloads per 5 minutes. The server downloads at most once an hour and keeps the last copy if a download fails.
- A third-party project notes that Forex Factory's terms restrict automated use. Check them before any public or commercial use, or set `DISABLE_CALENDAR=1`.
- **Past days (replay):** imported by the user from a CSV (such as the Kaggle Forex Factory news dump, 2007 to 2026), saved per month in `.data/calendar-history/`. Includes actual, forecast and previous. The clock times carry no zone, so the importer detects it from US Non-Farm Payrolls (08:30 New York) or takes the one the user picks. The dataset's licence and Forex Factory's terms: personal use, do not redistribute what is saved.
- Colours: low grey, medium yellow, high red, holiday outlined grey. (Forex Factory's own site uses orange for medium.)
- The format was taken from third-party descriptions; `check:providers` confirms it from your network.

## Price differences

Forex and CFDs have no central market. Highs, lows and closes differ between Deriv, Capital.com and what you see on TradingView, which uses the feed named on its chart.

## Going public

A public or paid product needs a **commercial display licence** for every asset class it shows, and exchange agreements for equities and some indices. The provider interface means a licensed vendor can replace these without touching the chart.

## Adding a provider

1. Implement `MarketDataProvider` (`src/lib/market/providers/types.ts`): intervals, `fetchBars`, `fetchQuotes`, live mode and, for server streams, `stream`.
2. Add its id to `ProviderId`, register it in `registry.ts`, and add its listings and names in `symbols.ts`.
3. Add tests with sample payloads and a check in `scripts/check-providers.mjs`.

## Sources

- Capital.com: <https://open-api.capital.com/>, <https://img.capital.com/docs/CCSV_T-Cs_V20.pdf>
- Deriv: <https://developers.deriv.com/docs/intro/api-overview/>, <https://developers.deriv.com/llms/ticks-history.md>, <https://developers.deriv.com/llms/active-symbols.md>, <https://developers.deriv.com/docs/options/ws-public/>, <https://docs.deriv.com/tnc/business-partners-api-user.pdf>
- Binance: <https://developers.binance.com/docs/binance-spot-api-docs/faqs/market_data_only>, <https://developers.binance.com/docs/binance-spot-api-docs/rest-api>, <https://data.binance.vision/Binance_Vision-Terms_of_Use.pdf>
- Calendar: <https://github.com/apieverywhere/forex-calendar>

## MetaTrader bridge (any MT4/MT5 broker, no broker API needed)

Added 11 December 2026. Replaces the OANDA and Twelve Data plans, which the owner scrapped (OANDA does not accept Nigerian clients; Twelve Data's free tier is too limited). Nothing from those two was committed.

- An Expert Advisor in the owner's own terminal (`mt-bridge/NeroBridge.mq5` / `.mq4`) POSTs prices to `/api/bridge/sync` and answers history requests via `/api/bridge/result`. MetaTrader can only make outbound requests, so the reply to each sync carries the work. Wire format and parsing: `src/lib/market/bridge/protocol.ts`; in-memory hub: `src/lib/market/server/bridgeHub.ts`; provider `mt`; ids `MT:<bridge>.<symbol>`.
- Auth: shared secret `MT_BRIDGE_TOKEN` in header `X-Bridge-Token` (constant-time compare, lockout after 20 wrong tries per address per 15 minutes, 2 MB / 1 MB body caps). `/api/bridge/*` skips the site Basic-auth gate because a terminal cannot log in; `/api/market/*` data is still gated like the other keyed brokers.
- Terminal closed means the chart reports it (`/api/market/status` lists `terminals`). No prices are stored or invented. Native timeframes M1 to D1; others are aggregated.
- Server clock is converted to UTC (`auto`, `UTC`, `NY+7`, zone name); a guessed clock is flagged. Daily bars keep the broker's trading date.
- Licensing: it is the account holder's own broker feed; do not redistribute (see `risks.md`).
- **Tested:** `tests/bridge.test.ts` (protocol, clock, hub, provider, routes). **Not tested:** the two EAs have not been compiled or run in a real terminal; no UI for connection setup yet (status is in `/api/market/status` and the chart's source/state messages).

## BiQuote and FastForex

Added 14 December 2026, read from each service's published docs (biquote.io/docs, fastforex.io/docs). **Neither has been run against the live service yet**: the build environment could not reach them. Requests and replies follow the documentation and are tested against local stand-ins. `npm run check:providers` shows what your account actually returns.

| | BiQuote | FastForex |
|---|---|---|
| Access | No key. 15,000 requests/min per address | `FASTFOREX_API_KEY` in `.env.local` (copy `.env.example`); sent as header `X-API-KEY` |
| Markets | Live markets from `/api/symbols?liveOnly=true` (about 280 of 1,700 quote at a time): forex, gold, indices, crypto, some stocks | FX pairs from `/fx/pairs` (about 2,300) and metals from `/metals/instruments` |
| Candles | 1m, 5m, 15m, 30m, 1h, 4h, 1d; **rolling windows only** (about 300 one-minute bars, 168 hourly, 500 daily), mid price, tick-count volume | 1m, 1h, 1d; **100 per request**; bid price; no volume. Other timeframes are built from these |
| Live | Server polls `/api/latest` about once a second (its SignalR hub is not used, to avoid a dependency); stale quotes are never sent as live ticks | Server holds one websocket (`wss://fastforex.wsdx.io`, `fx1s`/`metals1s`); standard plan: 5 symbols per connection (`FASTFOREX_STREAM_SYMBOLS`) |
| Bid/ask | Yes | Yes |
| Day change | From BiQuote's own `dayDiffPercent` (not confirmed whether it is against the previous close or the day's open) | None (no previous close in the quotes) |
| Source | MetaTrader broker feed, CFD pricing, not exchange data | Aggregated FX/metals feed |

**FastForex plans (from its docs, confirm on your account):** quotes and the pair list are listed for the Extra and Premium plans; OHLC candles, metals and the metals list for Premium only. The One plan gives mid-price rates and daily history, which this app does not use for charts. When an endpoint is not on your plan the chart says so (HTTP 403 is reported as "not on your plan").

- **Daily bars** are dated as FastForex and BiQuote date them (UTC); the trading-day alignment with other brokers is not verified.
- **Licensing:** BiQuote says its data is not exchange-licensed and publishes no redistribution terms; treat it as personal use. A FastForex key does not grant redistribution rights (see `risks.md`). FastForex is gated like the other keyed brokers: in production its data is served only when `SITE_ACCESS_PASSWORD` is set.
- Switch off with `DISABLE_BIQUOTE=true` / `DISABLE_FASTFOREX=true`. Test overrides: `BIQUOTE_API_URL`, `FASTFOREX_API_URL`, `FASTFOREX_WS_URL`.
