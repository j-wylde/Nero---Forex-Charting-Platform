# Status and roadmap

> Test counts and dates below are old. Newer state is in [../PROJECT_STATUS.md](../PROJECT_STATUS.md) and [../TODO.md](../TODO.md). The order of work below still applies.

Updated 29 November 2026. “Tested” means automated tests against local stand-ins (303 unit, broker, feed, sync and database tests; 56 browser steps in Chromium). On the owner's machine, `check:providers` passed for Binance and Deriv candles on 28 November 2026. **Capital.com, the calendar feed and Deriv's live stream have not been checked against the live services.** Cloud saving has not been run against a hosted Supabase project by the developer.

## Status

| Phase | Done | Not done |
|---|---|---|
| 1 Foundation | Setup, design system, layout, resizable panels, themes, schema + RLS, email auth screens, optional Google, profile and avatar, cloud sync | Live verification of auth, email delivery and OAuth |
| 2 Core charting | Chart engine, symbol search and categories, three brokers (Binance, Deriv, Capital.com) chosen per chart, history paging, live updates, reconnection, timeframes, 12 chart types, log and % scales, countdown, bid/ask, session separators, time zones, date ranges, candle and canvas colours | Live checks of Capital.com and the Deriv stream, extended hours, market holidays |
| 3 Technical analysis | 36 indicators, 13 drawing tools with per-tool styles and text, position tools, cursor choice, eight-point rectangle resize, movable drawing toolbar, object tree, 1–8 chart layouts with sync, multiple watchlists, chart settings | See below |
| 4 Advanced tools | Script editor and Pine-inspired language with saved versions, strategy tester, bar replay with practice trades, alerts (also set from the price scale), trading journal | Multi-timeframe scripts, code formatting, server-side and email alerts |
| 5 Community | — | Ideas, profile pages, comments, likes, follows, share links, embeds |
| 6 Productivity | PNG and JPEG download, copy image, CSV, market screener, weekly economic calendar | Print, PDF reports, news, calendar actual results and other weeks |
| 7 Production | Security headers, rate limits, error states, unit/database/browser tests | CSP, monitoring, logging, load testing, cross-browser testing, accessibility audit, CI, background workers |

### Phase 3 remainder

- Indicators: volume profile (session, visible range, fixed range), anchored VWAP, order/breaker/mitigation blocks, inverse FVG, BOS/CHoCH/MSS, liquidity sweeps and pools, equal highs/lows, premium/discount, OTE, Judas swing, displacement, consequent encroachment.
- Drawings: regression trend and cross-chart sync of drawings on different markets. (The other tools once listed here were built on 30 November; pitchforks were left out at the owner's request.)

### Known limits of what is built

- Alerts stop when the app is closed. Webhooks are sent from the browser and delivery is not confirmed.
- The script language is not Pine Script: no `request.security`, user types, maps, matrices, tables, line or box objects, `switch` or libraries.
- The screener has no market capitalisation or custom script conditions.
- Deriv data has no volume and no seconds intervals, and has no commodities or US2000 (Capital.com does). Its weekly and longer history may be short.
- The calendar covers the current week only and has no actual results.

## Order of work

| Step | Scope | Exit check |
|---|---|---|
| 0 | Run this version with live data on a weekday; fix what differs | `check:providers` passes for Deriv and Capital.com, and charts update |
| 1 | ICT/SMC studies and volume profile (indicator maths in a worker) | Each study has written rules and no-repaint tests |
| 2 | Background alert worker, email and push | Alerts fire with the browser closed |
| 3 | Remaining drawing tools and templates | Browser tests per tool |
| 4 | Community and sharing | Moderation, reporting and RLS tests |
| 5 | Licensed calendar with results, news, PDF reports | Licensed sources with attribution |
| 6 | Production hardening | Data licences signed before public launch |
