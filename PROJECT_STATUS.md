# Project status

ChartingPips: a TradingView-style charting terminal (Next.js, TypeScript, Tailwind, Lightweight Charts, Supabase). Architecture: `docs/architecture.md`. Rules: `CLAUDE.md`.

## State on 7 December 2026
- Charting, drawings, indicators, Pine scripts (PineTS in a Worker), strategy tester, replay, alerts, journal, screener, news, calendar, watchlists, layouts, Supabase sync: working and covered by `npm test` (562 tests) and `npm run test:e2e` (84 steps).
- Security review done; fixes on branch `security-fixes` awaiting merge (see `HANDOFF.md`).
- Not built yet: community and sharing features, server-side alert processing (alerts need an open tab), PDF reports.

## Security posture
- Row Level Security on every user table; plan cannot be changed by the user; limits enforced in the database for layouts, watchlists, alerts and scripts (the last two from migration 0005).
- Outbound requests to user or publisher addresses go through `src/lib/market/server/netGuard.ts`.
- Production CSP in `next.config.ts`; the script worker has no network.
