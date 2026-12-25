# ChartingPips

A charting terminal for forex, metals, indices, commodities, crypto, stocks and ETFs, built with Next.js, React, TypeScript, Tailwind CSS, Zustand, TanStack Query, TradingView Lightweight Charts™ and Supabase.

**Continuing this project?** Start with [CLAUDE.md](CLAUDE.md).

**This is not yet the full product in the brief.** Charting, drawings, multi-chart layouts, watchlists, the screener, scripting, backtesting, bar replay, alerts, the journal and a weekly economic calendar are built. Community features, news, PDF reports and a server-side alert worker are not. See [PROJECT_STATUS.md](PROJECT_STATUS.md) and [TODO.md](TODO.md).

## What works

- **Markets:** 99 built-in markets, listed per broker (152 listings), plus whatever else your brokers list. You pick the broker for each chart, in symbol search or next to the symbol name.
- **Data:** live and historical candles from Binance, Deriv and Capital.com, older history loaded as you scroll back, reconnection, a status label (live, polling, closed, reconnecting, unavailable) with the source name. No prices are ever generated or gap-filled by the app.
- **12 chart types:** candles, hollow, bars, line, area, baseline, Heikin Ashi, Renko, line break, range, Kagi, point and figure.
- **Timeframes:** 1s to 12M, plus custom intervals. Intervals a source lacks are built from smaller bars (the status label says so).
- **36 indicators,** including TDI, Ichimoku, Supertrend, VWAP, previous day/week/month levels, fair value gaps and session kill zones.
- **40 drawing tools** (lines, parallel channel, Fibonacci, Gann fan, harmonic and Elliott patterns, positions, measure, brush, shapes, text and stickers) with a favourites toolbar, templates, right-click menu and keyboard shortcuts, plus drag, resize from every side and corner, lock, hide, copy/paste, magnet, undo/redo and an object tree. A movable toolbar appears on the selected drawing. Each tool remembers its own style. Lines, shapes and Fibonacci take aligned, formatted text. Rectangles and channels have an optional middle line. Long and short position tools stay pending until price reaches the entry, show their figures inside the box and move, widen and adjust stop and target independently. The remove button offers drawings, indicators or both.
- **Chart controls:** date ranges (1D to All), go to date, time zone, percent, log and auto scale, a **+** beside the price scale to set an alert or draw a line at that price.
- **Appearance:** candle body, border and wick colours, canvas colours, hollow bodies; the chart theme can differ from the interface theme.
- **Economic calendar:** this week's events with grey, yellow and red impact marks, filtered by impact and currency. In replay it shows the replay day's events up to the replay time; past days come from a calendar CSV you import (below).
- **Layouts:** 1, 2, 3, 4, 6 or 8 charts, each with its own market, interval and indicators; optional linked symbol, interval and crosshair; save, rename and duplicate.
- **Watchlists:** several lists, drag to reorder, choose columns, sort, import, export, copy to share.
- **Market screener:** scans a category on one interval and filters by price, change, volume, RSI, volatility, moving averages, MACD and a technical rating.
- **Script editor:** a Pine-inspired language for your own indicators and strategies. **It is not Pine Script** and many Pine scripts will not run. The editor's reference panel lists what is supported. Earlier saved versions of a script can be reopened.
- **Strategy tester:** sizing, commission, spread, slippage, leverage, date range; metrics, equity and drawdown curves, trade list, CSV.
- **Bar replay:** step or play from a past date on all open charts, with practice trades.
- **Alerts:** price, percent change, indicator, drawing line and script conditions; pop-up, sound, browser notification and webhook. **They only run while the app is open in a tab.**
- **Trading journal:** manual and replay trades, R multiples, summary figures, CSV.
- PNG, JPEG and CSV export, copy chart image.
- Email and optional Google sign-in with cloud saving (needs Supabase).

## Run it in VS Code

Requires Node.js 20.9 or newer (22 recommended).

```bash
npm install
cp .env.example .env.local     # Windows PowerShell: copy .env.example .env.local
npm run dev
```

Open <http://localhost:3000>. With an empty `.env.local`, crypto (Binance) and forex, metals and major indices (Deriv) use public data with no key, and you are in guest mode (work is saved in the browser).

### Updating from the previous version

1. Keep your own `.env.local`. Delete any lines for data providers that are no longer listed in `.env.example`.
2. Add the Capital.com lines below.
3. Replace the project files, then run `npm install`.
4. If you use Supabase, run any migrations you have not run yet, in order: `0003_broker_symbols.sql` (drawings on broker symbols) and `0004_watchlist_sections.sql` (watchlist sections).

## Data sources

| Source | Gives you | Setup |
|---|---|---|
| Binance | Crypto, streamed | Nothing |
| Deriv | 25 forex pairs, metals, 10 index contracts, BTC and ETH; streamed, bid/ask | Nothing |
| Capital.com | Forex, metals, indices, commodities, crypto, shares; streamed, bid/ask | API key (below) |

### Historical calendar (optional, for replay)

The live feed only has the current week. To see past events while you replay, download a calendar CSV (for example the
[Forex Factory news dump on Kaggle](https://www.kaggle.com/datasets/seyyedalimajedi/forexfactory-news-csv)), open the
Calendar panel, choose **Import history (CSV)** and pick the file. The time zone of the clock times is found from the
file's Non-Farm Payrolls rows, or you can choose it. The data is saved in `.data/calendar-history/` on your computer.
Set `DISABLE_CALENDAR_IMPORT=1` on a shared host.

### Capital.com setup

1. In Capital.com, turn on two-factor sign-in, then Settings → API integrations → Generate new key. Type a password for the key.
2. Add to `.env.local`:

```bash
CAPITAL_API_KEY=your-key
CAPITAL_IDENTIFIER=you@example.com
CAPITAL_API_PASSWORD="the-key-password"
CAPITAL_ENV=demo        # or live, to match the account the key belongs to
```

3. Write any `$` in the password as `\$`.
4. Restart `npm run dev`, then check it:

```bash
npm run check:providers
```

**The key can place trades.** This app only reads sign-in, market and price data, but use a demo key, keep it out of Git and do not share it.

About the data:

- Weekly, monthly and longer bars on Deriv and Capital.com are built from daily bars and the newest one updates live. How far back they go depends on what the broker returns; the chart says when Deriv's history is short.
- Deriv has no volume and no seconds charts. Its index prices are its own OTC contracts.
- Prices differ between brokers and from TradingView.
- **All of these sources are for your own use.** Showing the data to other people needs permission or a licence. See [docs/data-providers.md](docs/data-providers.md).

## Accounts and cloud saving (optional)

1. Create a project at [supabase.com](https://supabase.com).
2. In the SQL editor run the files in `supabase/migrations` in order: `0001_foundation.sql`, `0002_workspace_documents.sql`, `0003_broker_symbols.sql` (or `supabase db push` with the CLI). Run only the ones you have not run before.
3. Put the project URL and the public anon/publishable key in `.env.local`. Never use the service role key.
4. In Authentication → URL Configuration, set the Site URL and add `http://localhost:3000/auth/callback` (and the same path on your domain) to the redirect URLs.
5. For Google sign-in, enable the provider in Supabase and set `NEXT_PUBLIC_ENABLE_GOOGLE_AUTH=true`.
6. Configure your own SMTP server before inviting real users; the built-in mailer is meant for testing.

On first sign-in, guest work seeds an empty account. After that the cloud copy wins at sign-in, and later edits from two devices resolve as last write wins.

## Shortcuts

| Keys | Action |
|---|---|
| Type a letter, or Ctrl/⌘ K | Symbol search |
| Alt T / H / V / F / R | Trend line, horizontal, vertical, Fibonacci, rectangle |
| Alt A | Jump to latest bars |
| Ctrl/⌘ Z, Ctrl/⌘ Y | Undo, redo |
| Ctrl/⌘ C, Ctrl/⌘ V | Copy, paste a drawing |
| Delete | Delete the selected drawing |
| Esc | Cancel tool / deselect |
| Shift →, Shift ↓ | Bar replay: step forward, play or pause |

## Testing

```bash
npm run typecheck
npm test                 # unit, broker, feed, sync and database tests
npm run build
npm i -D playwright && npx playwright install chromium   # once, for browser tests
npm run test:e2e         # drives the production build in Chromium
```

- Indicator results are compared with TA-Lib, computed in the test by the `ta-lib` npm package (`scripts/generate-test-candles.py` regenerates the input candles).
- Database tests run the real migrations, row level security and plan limits in an in-process Postgres (PGlite) with stand-ins for Supabase's auth and storage schemas.
- Broker, calendar and browser tests use **local stand-ins** for Binance, Deriv, Capital.com and the calendar feed, with generated data. They prove the app handles the documented formats, not that the real services accept your account. That is what `check:providers` is for.
- Browser tests run in Chromium only. Firefox and Safari are untested. Two steps wait for a stand-in price to change, which can take over a minute.

## Deploying

Any Node host or Vercel works (`npm run build && npm start`).

- Set environment variables in the host, not in the repository.
- Capital.com is **disabled in production** unless `SITE_ACCESS_PASSWORD` is set, which puts the whole site behind that password (any username).
- Binance and Deriv need no key and stay on without a password. Set the password anyway unless you have permission to show their data to others.
- Caches, rate limits, the Capital.com session and the stream counter live in each server instance. Several instances multiply broker usage and sign-ins.
- **Alert webhooks and email** go out from the server (`POST /api/alerts/notify`). Only a signed-in user may send them. A webhook must be an `https://` address on the public internet (private, loopback and cloud-metadata addresses are refused, and the address that was checked is the one connected to). Email needs `RESEND_API_KEY` and `ALERT_EMAIL_FROM` (a sender address your Resend account may use; Resend only sends to other people from a domain you have verified), and goes only to the confirmed email address of the signed-in account. Without Supabase accounts (a personal deployment), email goes only to the addresses listed in `ALERT_EMAIL_ALLOWED` (comma separated); with none listed, no email is sent. Alerts are still checked by an open browser tab, not by the server. Each account may send 20 emails an hour. On Fly the caller's address comes from `Fly-Client-IP`; behind another proxy, make sure it appends the caller's address to `X-Forwarded-For` (only the last entry is trusted).
- Deriv history and quotes are fetched by the server over a websocket, and live prices go straight from the browser.
- The Capital.com live stream is relayed as server-sent events. Serverless hosts cut long requests (this route asks for 300 s); the chart reconnects, but a long-running Node server suits it better.

## Project layout

```
src/app            routes, API handlers, auth pages
src/chart          chart controller, drawing layer, custom series
src/components     terminal UI
src/lib/market     symbols, timeframes, candles, providers, server cache
src/lib/feed       browser-side history + live stream
src/lib/indicators indicator maths and definitions
src/lib/charttypes chart transformations
src/lib/drawings   drawing model, text layout and geometry
src/lib/script     script language, interpreter, broker, worker
src/lib/alerts     alert conditions and monitor
src/lib/replay     bar replay
src/lib/screener   market screener
src/lib/calendar   economic calendar feed
src/lib/trading    practice trade rules
src/store          workspace state
supabase           database migrations
tests              unit, database and browser tests
docs               architecture, providers, roadmap, risks
```

## Attribution

Charts are drawn with [TradingView Lightweight Charts™](https://www.tradingview.com/) (Apache-2.0), Copyright (c) 2025 TradingView, Inc. Keep the on-chart attribution mark and the notice on the About page (`/about`). This project is not affiliated with or endorsed by TradingView, Binance, Deriv, Capital.com or Forex Factory.
