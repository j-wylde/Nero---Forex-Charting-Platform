# Architecture

## Layers

```
Browser
  components/terminal ──> store/workspace (Zustand, persisted) ──> lib/persistence ──> Supabase (RLS)
        │
  ChartArea ──> ChartPane (1–8) ──> chart/ChartController ──> Lightweight Charts + DrawingLayer
        │                                  ▲  transforms, indicators, script output
        │            script worker ────────┘  (lib/script: parser, interpreter, broker)
        ├─> lib/replay/ReplaySession (only closed past bars)
        └─> lib/feed/ChartFeed ──REST──> /api/market/candles ─┐
                     └──live──> Binance and Deriv websockets  │  server only
                                /api/market/stream (SSE) ─────┤  Capital.com session
                                                              ▼
                              server/service (cache, limits, aggregation)
                                                              ▼
                                providers: binance, deriv, capital

  side panel ──> /api/market/calendar ──> server/calendar (1 h cache) ──> weekly feed
```

- The chart is imperative and lives outside React rendering, so ticks do not re-render the UI.
- `lib/` code is framework-free where possible and unit tested.
- Server state (quotes) uses TanStack Query. Workspace state uses Zustand.

## Data integrity rules

1. Bars are validated and de-duplicated; invalid bars are rejected and counted.
2. Gaps are never filled.
3. A symbol names its broker (`BROKER:KEY`). There is no failover to another broker, so one series never mixes sources.
4. Aggregated timeframes drop an oldest bucket that may be partial. The forming bucket is seeded from its sub-bars.
5. The newest bars are re-read from the provider after reconnecting and every 60 s.
6. Renko, range, line break, Kagi and point & figure are built from bar data, not ticks, so they can differ from tick-built charts.
7. Studies that need real bar times (VWAP, period levels, FVG, sessions) use source bars on Heikin Ashi and are withheld on non-time chart types.
8. Forex days roll at 17:00 New York. Capital.com daily bars are dated by trading day. Market holidays are not modelled.
9. Weekly bars built from daily bars group by UTC week, monthly by UTC month.
10. Replay shows only bars that had closed by the replay time. Script output and backtest results that use later bars are not shown.

## Scripts

- Source is parsed to a syntax tree and interpreted. `eval` and `Function` are never used, and scripts can reach only the built-ins the interpreter provides.
- Scripts run in a Web Worker with limits on steps, memory, time, loops, arrays, plots and call depth. A worker that exceeds the time limit is terminated.
- Strategy orders fill on later bars; the pure `broker` module holds the fill rules.

## Alerts

One tab (chosen with a browser lock) checks active alerts every second against chart or background feeds. Replaying charts are never used. Nothing runs when the app is closed.

## Charting library

| Option | Licence | Verdict |
|---|---|---|
| **Lightweight Charts 5** | Apache-2.0, attribution required | Chosen. Fast canvas rendering, panes, custom series and drawing primitives |
| Apache ECharts | Apache-2.0 | General purpose; more work to get trading behaviour |
| TradingView Advanced Charts / Trading Platform | Granted by TradingView on application | Not available for this project: their FAQ says they are not provided “for personal use, hobbies, studies, or testing”. They also include no bar replay or Pine Script |

Attribution: keep `attributionLogo` enabled and the notice on the `/about` page (“TradingView Lightweight Charts™ Copyright (c) 2025 TradingView, Inc. https://www.tradingview.com/”).

**Built here because the library does not provide it:** drawing tools and hit testing, all indicator maths, chart type transforms, Kagi and point & figure renderers, shaded fills and zones, session separators, candle countdown, data loading and streaming. The library only converts whole bar indexes to pixels, so positions between bars are interpolated.

**Still to be built:** volume profile renderer, server-side alert worker.

## Database

Implemented in `supabase/migrations` (0001 foundation, 0002 workspace documents, 0003 broker symbols). Row level security is on for every table.

| Table | Contents | Access |
|---|---|---|
| `plans`, `plan_limits` | Entitlement tiers and numeric limits | Read only |
| `profiles` | Name, avatar, plan | Owner; `plan_id` not user-writable |
| `user_preferences` | Current chart, theme, panels | Owner |
| `chart_layouts` | Named layouts (JSON) | Owner |
| `watchlists` | Ordered symbols | Owner |
| `drawings` | Objects per symbol (JSON) | Owner |
| `user_documents` | Alerts, alert history, journal and scripts, one JSON list each | Owner |
| storage `avatars` | Profile pictures | Public read, owner write |

Entitlements: limits are data. The database enforces layout and watchlist limits with triggers; the client reads the same rows through `allows()`. The per-chart indicator limit is enforced in the client only.

### Planned tables (not created)

| Phase | Tables |
|---|---|
| Scripts and testing | `backtest_runs` (scripts, their saved versions and the journal currently live in `user_documents`) |
| Server alerts | Row-per-alert tables and `notification_channels`, for a background worker |
| Community | `ideas`, `idea_snapshots`, `comments`, `reactions`, `bookmarks`, `reposts`, `follows`, `notifications`, `share_links`, `reports` |
| Productivity | `calendar_events`, `news_items` (only as far as vendor licences allow storage), `screener_snapshots` |

Alerts need an always-on worker holding provider streams and evaluating conditions; serverless request handlers cannot do this.

## Security

- Provider keys are read only in server modules (`server-only`) and never returned by the API.
- Capital.com API keys can place trades. Only the sign-in, market and price endpoints are called.
- Keyed providers are disabled in production without `SITE_ACCESS_PASSWORD`.
- Market routes are rate limited per client address (trustworthy only behind a proxy that sets it).
- Auth redirects accept same-site paths only.
- Basic security headers are set. A Content Security Policy is still to be added.

## Performance

- Streams are applied to the newest bar; indicator redraws are throttled.
- History is paged (600 bars) and capped at 50,000 bars per chart.
- User scripts run in a worker, at most once a second per chart, over the newest 10,000 bars.
- Built-in indicators still recompute over all loaded bars. Move them to a worker or make them incremental before adding heavy studies.

## Charting library sources

- <https://www.tradingview.com/free-charting-libraries/>
- <https://www.tradingview.com/charting-library-docs/latest/getting_started/Frequently-Asked-Questions/>

## Pine script execution (PineTS)

- The app routes user script requests through `src/lib/script/script.worker.ts` to `runPineScript()`.
- PineTS receives only native `//@version=5` or `//@version=6` source. The UI adapter does not enable PineTS trusted-JavaScript mode, callbacks, third-party providers, or library resolvers.
- Worker termination remains the outer hard deadline; PineTS also receives a max loop budget and an execution deadline. The Worker boundary is required because a deadline checked on the executing thread cannot interrupt a single blocking synchronous operation.
- PineTS (pinned 0.13.1)'s native Pine implementation transpires and validates a closed-world artifact before executing generated JavaScript with `Function`. This is a deliberate dependency-specific exception to the earlier application-level rule forbidding `eval`/`Function`; the app itself does not compile user strings and only enables the library's verified Pine source path. Keep execution in the disposable Worker; do not run it in the UI/main thread or use trusted-JavaScript mode.
- Market data is passed as the chart's current broker candle array. Never configure a second provider as a fallback. Verify secondary-timeframe requests before treating them as supported.
- PineTS runtime support is experimental and not full TradingView compatibility. The adapter may omit some render details and strategy metrics; warn rather than presenting unsupported output as complete.

## Analyst

`src/lib/analysis/` is framework-free and unit tested. `analyse(input, settings, modules)` in `engine.ts` runs a registry of modules (`MODULES`: structure, candles, supply/demand, order blocks, gaps, liquidity, levels, and the three chart-pattern sets) over **closed bars only** and returns findings (`id`, `model`, `kind`, `direction`, `startTime`, `endTime`, `levels`, `evidence`, `reason`, `confidence` with `confidenceWhy`, `state`) plus a bias with its reasons. Swings need `strength` bars on each side, so a swing is only used `strength` bars after it forms; there is no look-ahead (a prefix-versus-full test checks this). A new detector is a new `AnalysisModule` added to `MODULES`.

Chart patterns live in `src/lib/analysis/patterns/` (`reversals`, `consolidations`, `flags`, shared `geometry`). They use only confirmed swings and closed bars. A finding may carry `lines` (time/price anchors); `findingToDrawings` draws each as a trend line, and the explain parser drops `lines` so only the known fields reach the model.

`run.ts` cuts the bars to those closed by `now` (the replay clock in replay) and names the panel state. `drawings.ts` turns a finding into ordinary labelled `rect`/`hline` drawings, only when the user presses a draw button. `components/analyst/` is the sidebar tab; `useAnalysis` re-runs when a closed bar changes, not on ticks. Settings (`analyst`) are persisted and synced as a preference.

The optional explanation is `POST /api/analyst/explain`: findings only, strict validation (`explain.ts`), signed-in senders, 20 a day, key server-only, reply rendered as plain text. `GET` reports whether a key is set.

