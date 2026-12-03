# To do

In priority order. Update after every piece of work.

## Now

- [ ] Drawings: Ctrl+click multi-select (needs multiple selection in the store, floating toolbar and object tree), Ctrl + eraser partial erase, Ctrl+Alt+H hide all drawings, Shift constrain while dragging a handle, a browser step for the Ctrl magnet flip
- [ ] Owner: check the 3 December zoom fixes (select a favourite tool while zoomed in: view must not change; drag price/time axis and wheel with a tool held). The first bug could not be reproduced here; report exact steps if it persists
- [ ] Pine adapter: draw `fill()`, `barcolor()` and `plotcandle()` output (now skipped with a warning)
- [ ] Owner: add `TICKSTREAM_API_KEY` (and `TICKSTREAM_PLAN`) to `.env.local`, open `TICKSTREAM:ES`, and report: status label, history depth, live ticks, watchlist quotes. Add tick-stream to `scripts/check-providers.mjs`
- [ ] Owner: try the full-article reader on real stories; report publishers that extract badly, are blocked or object
- [ ] Futures: daily-change on the watchlist (needs a source for the previous close), a daily bar built from stored trades, a futures screener category

- [ ] Script editor: check autocomplete and error markers against Pine v6 (they may still use the legacy parser in `src/lib/script/lang/`); remove the legacy interpreter once nothing needs it
- [ ] PineTS: move to 0.14.0 when it is published as a package; spread, risk-% sizing and `request.security` are not supported or unverified
- [ ] Owner: check the second 2 December batch: pane border, colour opacity, double-tap on the chart, template menu per tool, drag-to-reorder favourites, ChartingPips name
- [ ] Optional: rename the `forexcharts.*` storage keys with a one-off migration that copies old data

- [ ] Owner: add `FINNHUB_API_KEY` and/or `MARKETAUX_API_TOKEN` (see `.env.example`), run `npm run check:providers`, confirm News with live data; read each service's terms before public display
- [ ] Owner: check the 2 December fixes: cursors (rectangle sides and corners, watchlist rows, alert lines, dividers), template text, News
- [ ] News follow-ups: change % beside related tickers in the article view, per-symbol-class source choice, BoE/BoJ feeds once their terms are read
- [ ] Deployment advice and guide (Vercel or Netlify; the app has a long-running price stream relay)
- [ ] Owner: check the 1 December requests (arrow keys, Visibility, object tree, hand cursor, template delete, draggable dialogs, market panel)
- [ ] Owner: confirm the ray-text and pending-position fixes
- [ ] Browser steps for the drawing tools that have none yet (touch long press too)

## Before launch

- [ ] Owner: run `npm run check:providers` on a weekday; confirm the Capital.com watchlist quotes and the Deriv live stream
- [ ] Owner: create the Supabase project, run migrations 0001–0004, test sign-up, email and sync
- [ ] Owner: obtain data licences that allow public display
- [ ] Choose hosting that supports the long-running stream relay; deployment guide
- [ ] Server-side alert worker with email or push
- [ ] Content Security Policy, error monitoring, logging, CI
- [ ] Firefox and Safari testing, accessibility pass, load test

## Features still missing

- [ ] ICT/SMC studies: order, breaker and mitigation blocks, inverse FVG, BOS/CHoCH/MSS, liquidity sweeps and pools, equal highs/lows, premium/discount, OTE, Judas swing, displacement, consequent encroachment (each needs written rules and no-repaint tests)
- [ ] Volume profile (session, visible, fixed range) and anchored VWAP
- [ ] Community: ideas, profiles, comments, likes, follows, notifications, share links, embeds
- [ ] Calendar actual results and other weeks (licensed sources)
- [ ] PDF analysis reports, print
- [ ] Scripts: multi-timeframe data, formatting
- [ ] Paid plans and billing (the limits layer exists in `src/lib/entitlements`; no payments or tier management)
- [ ] Extended hours and market holidays
- [ ] Watchlist sharing, cross-market drawing sync, custom layouts
