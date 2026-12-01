# Project status

Updated 1 December 2026. Current work and test state: [HANDOFF.md](HANDOFF.md). Outstanding work: [TODO.md](TODO.md).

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
| Supabase | Accounts, cloud saving | **No** (database rules tested in PGlite only) |

Twelve Data and OANDA were removed at the owner's request. Dukascopy was discussed and not recommended.

## Features built

| Area | State |
|---|---|
| Markets | 99 built-in markets (152 broker listings) plus broker search; broker chosen per chart |
| Chart | 12 chart types, 1s–12M and custom intervals, history paging, live updates, reconnection, status label, log and percent scales, countdown, bid/ask, session separators, time zones, date ranges, colours, optional animations |
| Drawings | 40 tools: lines, channel, Fibonacci, Gann fan, harmonic and Elliott patterns, positions, measure, brush, shapes, text, marks, stickers. Settings (style, text, coordinates, levels), templates, favourites toolbar, cursor modes including eraser, magnet, stay-in-drawing, lock all, right-click menu, price and time axis labels, per-interval visibility, arrow-key moving, object tree and data window (side panel and bottom panel), undo/redo |
| Input | Drag with a hand cursor, draggable dialogs and replay bar, keyboard shortcuts with help dialog, type a number to change interval, tooltips |
| Tests | 426 unit, broker, feed, sync and database tests; 74 Chromium browser steps against local stand-ins (passed 1 December) |
| Indicators | 36, including TDI, Ichimoku, Supertrend, VWAP, period levels, fair value gaps, kill zones |
| Layouts | 1, 2, 3, 4, 6 or 8 charts with optional sync; saved layouts |
| Watchlist | Several lists, sections, drag to reorder, columns, sort, import, export, copy |
| Market panel | Resizable panel under the watchlist: quote, day and 52-week ranges, performance, seasonals chart and monthly table, from the broker's daily bars |
| Screener | Per category and interval |
| Scripts | Own Pine-inspired language (not Pine Script), versions, strategy tester |
| Replay | Step and play with practice trades; no future bars. Watchlist is tucked away and can be reopened |
| Alerts | Price, percent, indicator, drawing line, script; draggable lines on the chart. **Only while a tab is open** |
| Other | Trading journal, economic calendar (current week, no actuals), PNG/JPEG/CSV export, copy image, email and optional Google sign-in |

## Progress by phase

| Phase | Done | Not done |
|---|---|---|
| 1 Foundation | Layout, themes, schema with row level security, auth screens, profile, sync | Live check of auth, email and OAuth |
| 2 Core charting | Listed above | Live checks, extended hours, market holidays |
| 3 Technical analysis | Listed above | Volume profile, anchored VWAP, most ICT/SMC studies; regression trend |
| 4 Advanced tools | Scripts, tester, replay, alerts, journal | Multi-timeframe scripts, code formatting, server and email alerts |
| 5 Community | — | All of it |
| 6 Productivity | Exports, screener, weekly calendar | Print, PDF reports, news, calendar results |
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
