# Project status

Updated 2 December 2026. Current work and test state: [HANDOFF.md](HANDOFF.md). Outstanding work: [TODO.md](TODO.md).

**Not launch ready.** See "Before a public launch" below.

## Stack

Next.js 16 (App Router), React 19, TypeScript 5.9, Tailwind CSS 4, Zustand 5, TanStack Query 5, Lightweight Charts 5, CodeMirror 6, Supabase (optional), Vitest, Playwright, PineTS 0.14.0 (AGPL-3.0-only).

CodeMirror is used instead of Monaco for the script editor. Lightweight Charts was chosen because TradingView's Advanced Charts licence is not available for this kind of project.

## Integrations

| Service | Use | Verified against the live service |
|---|---|---|
| Binance public data | Crypto candles and stream | Candles: yes (owner's machine, 28–29 Nov) |
| Deriv public websocket | Forex, metals, indices, BTC/ETH | Candles: yes. Live stream: **no** |
| Capital.com (owner's key) | Forex, metals, indices, commodities, crypto, shares | Last run passed on 29 Nov. The later watchlist-quote fix is **not** confirmed live |
| Forex Factory weekly export | Economic calendar | **No** |
| Supabase | Accounts, cloud saving | **No** (database rules tested in PGlite only) |

## Features built

| Area | State |
|---|---|
| Markets | 99 built-in markets (152 broker listings) plus broker search; broker chosen per chart |
| Chart | 12 chart types, 1s–12M and custom intervals, history paging, live updates, reconnection, status label, log and percent scales, countdown, bid/ask, session separators, time zones, date and price scale controls |
| Drawings | 40 tools plus settings, templates, object tree, undo and redo |
| Tests | Existing baseline: 426 unit/broker/feed/sync/database tests; 74 Chromium steps (1 December). PineTS integration tests authored on feature branch but not run. |
| Indicators | 36 built-in indicators |
| Layouts | 1, 2, 3, 4, 6 or 8 charts; saved layouts |
| Watchlist | Multiple lists, sections, drag to reorder, columns, sort, import, export, copy |
| Market panel | Resizable symbol details and seasonals |
| Screener | Per category and interval |
| Scripts | PineTS 0.14.0 adapter is wired into the Worker for versioned Pine source; v5/v6 support is experimental. Plots, input metadata, alerts and closed strategy trades are mapped; background fills and accurate open-equity curves are partial. Not tested locally yet. |
| Replay | Step and play with practice trades; no future bars |
| Alerts | Price, percent, indicator, drawing line, script; browser/tab-dependent |

## Before a public launch

1. Data licences and redistribution rights (see [docs/risks.md](docs/risks.md)).
2. Assess AGPL-3.0 obligations and supply complete corresponding source/license notices for any distributed or network deployment using PineTS.
3. Run `npm install` to regenerate the lockfile, then typecheck, unit tests, build, and browser/e2e tests.
4. Verify PineTS request.security/data source behavior uses the same broker series, with no cross-broker fallback.
5. Hosting, Supabase, server-side alert work, live provider checks, Firefox/Safari testing.

## Technical decisions

| Decision | Why |
|---|---|
| PineTS runs only native, version-marked Pine source inside the existing terminating Worker | Broader Pine language support while keeping execution away from UI; no markerless JavaScript mode is enabled |
| Existing app's broker series is the only primary PineTS data source | Preserve one-broker-per-series and source consistency |
| PineTS strategy outcomes are adapted, but app tester settings and mark-to-market equity require parity validation | Avoid claiming identical tester semantics before comparison |

