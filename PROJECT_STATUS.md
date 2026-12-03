# Project status

Product name: **ChartingPips** (formerly ForexCharts; stored keys keep the old prefix, see HANDOFF).

Updated 2 December 2026. Current work and test state: [HANDOFF.md](HANDOFF.md). Outstanding work: [TODO.md](TODO.md).

**Not launch ready.** See "Before a public launch" below.

## Stack

Next.js 16 (App Router), React 19, TypeScript 5.9, Tailwind CSS 4, Zustand 5, TanStack Query 5, Lightweight Charts 5 (Apache-2.0, attribution required), CodeMirror 6, Supabase (optional), Vitest, Playwright. Architecture: [docs/architecture.md](docs/architecture.md).

CodeMirror is used instead of Monaco for the script editor. Lightweight Charts was chosen because TradingView's Advanced Charts licence is not available for this kind of project.

## Integrations

| Service | Use | Verified against the live service |
|---|---|---|
| Binance public data | Crypto candles and stream | Candles: yes (owner's machine, 28–29 Nov) |
| Deriv public websocket | Forex, metals, indices, BTC/ETH | Candles: yes. Live stream: **no** |
| Capital.com (owner's key) | Forex, metals, indices, commodities, crypto, shares | Last run passed on 29 Nov. The later watchlist-quote fix is **not** confirmed live |
| Forex Factory weekly export | Economic calendar | **No** |
| Federal Reserve and ECB press RSS | News (no key) | **No** (build machine cannot reach them; parsed against stand-ins) |
| Tick-stream futures (owner's key) | CME/CBOT/NYMEX/COMEX futures: candles built from trades, live stream | **No**. Tested against local stand-ins only. Free plan is 15 min delayed |
| Finnhub, Marketaux (owner's free keys) | News for forex, metals, crypto, indices, shares | **No**. Keys not yet set. Run `npm run check:providers` |
| Supabase | Accounts, cloud saving | **No** (database rules tested in PGlite only) |

Twelve Data and OANDA were removed at the owner's request. Dukascopy was discussed and not recommended.

## Features built

| Area | State |
|---|---|
| Markets | 99 built-in markets (152 broker listings) plus broker search; broker chosen per chart |
| Chart | 12 chart types, 1s–12M and custom intervals, history paging, live updates, reconnection, status label, log and percent scales, countdown, bid/ask, session separators, time zones, date ranges, colours, optional animations |
| Drawings | 40 tools: lines, channel, Fibonacci, Gann fan, harmonic and Elliott patterns, positions, measure, brush, shapes, text, marks, stickers. Settings (style, text, coordinates, levels), colour opacity, templates per tool (menu on the selected drawing and on the held tool), reorderable favourites toolbar, double-tap the chart to hide indicators, cursor modes including eraser, magnet, stay-in-drawing, lock all, right-click menu, price and time axis labels, per-interval visibility, arrow-key moving, object tree and data window (side panel and bottom panel), undo/redo |
| Input | Cursors say what a click does: resize arrows on box handles and sides, move arrow on a drawing, pointer on clickable rows and locked drawings, up-down arrow on alert lines, resize arrows on panel and pane dividers, closed hand only while panning the chart. Draggable dialogs and replay bar (move cursor on their grip), keyboard shortcuts with help dialog, type a number to change interval, tooltips |
| Tests | 512 unit, broker, feed, sync, news and database tests; 82 Chromium browser steps against local stand-ins (all 82 passed on 3 December) |
| Indicators | 36, including TDI, Ichimoku, Supertrend, VWAP, period levels, fair value gaps, kill zones |
| Layouts | 1, 2, 3, 4, 6 or 8 charts with optional sync; saved layouts |
| Watchlist | Several lists, sections, drag to reorder, columns, sort, import, export, copy |
| Market panel | Resizable panel under the watchlist: quote, day and 52-week ranges, performance, seasonals chart and monthly table, from the broker's daily bars |
| Screener | Per category and interval |
| Scripts | Own Pine-inspired language (not Pine Script), versions, strategy tester |
| Replay | Step and play with practice trades; no future bars. Watchlist is tucked away and can be reopened |
| Alerts | Price, percent, indicator, drawing line, script; draggable lines on the chart. **Only while a tab is open** |
| News | Right-sidebar News tab and a card under the watchlist: stories about the chart's market (time, source, related tickers), reading view with link to the publisher, source list that says what is not set up. Hidden during bar replay. Needs Finnhub and/or Marketaux keys; USD and EUR markets also get the Fed and ECB feeds without a key |
| Other | Trading journal, economic calendar (current week, no actuals), PNG/JPEG/CSV export, copy image, email and optional Google sign-in |

## Progress by phase

| Phase | Done | Not done |
|---|---|---|
| 1 Foundation | Layout, themes, schema with row level security, auth screens, profile, sync | Live check of auth, email and OAuth |
| 2 Core charting | Listed above | Live checks, extended hours, market holidays |
| 3 Technical analysis | Listed above | Volume profile, anchored VWAP, most ICT/SMC studies; regression trend |
| 4 Advanced tools | Scripts, tester, replay, alerts, journal | Multi-timeframe scripts, code formatting, server and email alerts |
| 5 Community | — | All of it |
| 6 Productivity | Exports, screener, weekly calendar, news | Print, PDF reports, calendar results, live check of news providers |
| 7 Production | Security headers, rate limits, tests | CSP, monitoring, logging, load, cross-browser and accessibility testing, CI, workers, deployment |

## Before a public launch

1. **Data licences.** The current free and personal keys do not allow showing prices to other people ([docs/risks.md](docs/risks.md)). Capital.com is switched off in production unless `SITE_ACCESS_PASSWORD` is set.
2. Hosting that keeps long-running connections open (the `/api/market/stream` relay), and a shared cache and rate limiter if there is more than one instance.
3. A configured and tested Supabase project.
4. A server-side alert worker, or tell users clearly that alerts need an open tab.
5. Live checks of every provider, and testing in Firefox and Safari.

## Technical decisions

| Decision | Why |
|---|---|
| Position tools stay "pending" until price trades at, or gaps across, the entry | A drawn position is not a trade. On the fill bar the target only counts when the bar proves it came after the entry |
| Text on rays and extended lines is aligned against the visible, clipped line | Right alignment must reach the price scale, not stop at the second point |
| Selected-drawing prices are shown as price-axis labels, not tags in the pane | Standard charting behaviour; keeps the pane clear |
| No new database migration for new drawing types | Drawings are stored as a size-limited JSON document with no type constraint |
| Pitchforks and other channel tools left out | Owner asked for parallel channel only |
| Cursor follows the action, not "draggable means hand" | The 1 December hand-everywhere change was wrong (owner, 2 December): a hand hid what a click does. Now resize arrows on handles, move on bodies, pointer on clickable things, closed hand only while panning |
| Drawing templates store the drawing's text | Saving a template dropped the words written on the drawing. `DrawingTemplate.text` is optional so older saves load; a template without text leaves the target's own text alone |
| News: server layer merges keyed and keyless sources, shows only provider-supplied text | No scraping or republishing of articles. Provider keys stay on the server; Finnhub key goes in a header; errors never contain the Marketaux token |
| News cache holds each service's unfiltered reply | Filtering per market happens after the cache, because a category feed is shared by every market in it (a bug caught by the browser test) |
