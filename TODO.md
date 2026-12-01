# To do

In priority order. Update after every piece of work.

## Now

- [ ] Pair news: card, list and article view ([docs/news-research.md](docs/news-research.md)); needs the owner's free Finnhub and/or Marketaux key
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
