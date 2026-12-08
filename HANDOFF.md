# Handoff

Last updated: 7 December 2026, by a Claude account working from the owner's web session.

## What was being worked on
A security review of the whole repository and fixes for everything it found. The work is on the branch `security-fixes` (not `main`), pushed to GitHub for the owner to review and merge.

## Done (all tested; see "Tested")
1. **Alert email relay closed** (`POST /api/alerts/notify`). It needs a signed-in user (`src/lib/market/server/alertAccess.ts`). Email goes only to the account's confirmed address. Without Supabase accounts, only addresses in the new `ALERT_EMAIL_ALLOWED` setting. Per-account limits (20 emails per hour, webhooks 30 burst then 1 per 2 s).
2. **Client address for rate limits** (`src/lib/market/server/api.ts`): uses `Fly-Client-IP`, else the LAST `X-Forwarded-For` entry, never the first (the caller writes that one). The limiter table (`LimiterTable`) drops the oldest key when full instead of clearing everyone.
3. **SSRF fixed** (`src/lib/market/server/netGuard.ts`, used by `alertDelivery.ts` and `article.ts`). `isPrivateAddress` now parses IPv6 and checks embedded IPv4 (`::ffff:7f00:1`, `::7f00:1`, NAT64, 6to4, Teredo ...) plus more IPv4 ranges. `guardedRequest` checks the address inside the connection's own DNS lookup, so DNS rebinding no longer works. Redirects are still followed by hand in the article reader, checked on every hop.
4. **Content-Security-Policy** (`next.config.ts`, production only). Page policy limits connections to self, Supabase and the two broker sockets. Script files under `/_next/static` carry `connect-src 'none'` plus `'unsafe-eval'`, so the Pine worker (which needs `Function`, see `AGENTS.md`) has no network. Pages keep `'unsafe-inline'` scripts (a nonce policy would force dynamic rendering of every page).
5. **Dockerfile** runs as the `node` user.
6. **Site password lockout** (`src/proxy.ts`): 10 wrong passwords in 15 minutes from one address gives 429.
7. **Migration `supabase/migrations/0005_security_hardening.sql`**: https-only `profiles.avatar_url` (NOT VALID, so old rows are untouched) and database enforcement of the `alerts` and `scripts` plan limits.
8. Removed the stray `__pinets_probe__.txt`.

## Files created or changed
Created: `src/lib/market/server/netGuard.ts`, `src/lib/market/server/alertAccess.ts`, `supabase/migrations/0005_security_hardening.sql`, `tests/net-guard.test.ts`, `tests/alert-notify-route.test.ts`, `HANDOFF.md`, `PROJECT_STATUS.md`, `TODO.md`.
Changed: `src/app/api/alerts/notify/route.ts`, `src/lib/market/server/{api,alertDelivery,article}.ts`, `src/proxy.ts`, `next.config.ts`, `Dockerfile`, `tests/database.test.ts`, `README.md`, `docs/risks.md`.
Deleted: `__pinets_probe__.txt`.

## Owner actions needed
- **Run migration 0005** in the Supabase SQL editor (it is not applied automatically; this session had no access to the hosted project). Safe to run twice.
- **Fly**: no new setting is required. Set `ALERT_EMAIL_ALLOWED` only if you run without Supabase accounts and want email alerts.
- Email alerts now fail for a signed-out user, with the message "Sign in to send alerts by email or webhook". That is intended.
- The Docker image now runs unprivileged. Not tested in a real Docker build here (no Docker in this workspace); the first Fly deploy is the test. If it fails to write `.next` at start, check the `--chown` on the `COPY` line.

## Tested
- `npm run typecheck`: clean.
- `npm test`: 27 files, 562 tests passing (539 before; 23 added: address guard, guarded requests, alert route auth and limits, migration 0005 on PGlite).
- `npm run build`: passes.
- `npm run test:e2e`: 84 steps, 0 problems, including the script editor and strategy tester under the production CSP; the runner counts any console error (CSP violations included) as a problem.
- Checked by hand on a production start: page and script-file CSP headers are present; an unauthenticated alert POST returns 403.

## Not tested
- A real Supabase project (login cookie path in `alertAccess.ts` is covered with a mock only).
- A real Fly deploy, a real Docker build, real email through Resend.
- That `Fly-Client-IP` is present on Fly (documented behaviour, not observed here).

## Known limits and decisions
- CSP keeps `'unsafe-inline'` for scripts on pages. Reason: Next.js inline hydration scripts; nonces need per-request rendering. Revisit before any shared or imported user scripts exist.
- Failed approach: none. A hex-form IPv6 bypass was confirmed by running the old `isPrivateAddress` before the fix.
- Not fixed (not a vulnerability here, only noted): the keyed-broker data and the stream endpoints are open to anyone who has the site password; one shared password, no per-user accounts on those routes.
- Dependencies were not audited (`npm audit` not run). Do that next.

## Exact next action
Review and merge `security-fixes`, run migration 0005, deploy, then run `npm audit` and check the CSP in the real browser console on the deployed site.

## Uncommitted changes
None once this branch is pushed.

## Update 8 December 2026: hosted Supabase project created
- New Supabase project **ForexCharts**, ref `hntacgboorojmxupgfuw`, region eu-west-1, org `j-wylde`. URL `https://hntacgboorojmxupgfuw.supabase.co`.
- Migrations 0001 to 0005 applied to it, plus new `0006_revoke_trigger_function_execute.sql` (revokes API execute on the four trigger functions; clears the 8 security advisor warnings). All 7 tables have RLS.
- `.env.local` written locally (gitignored) with the project URL and publishable key. Put the same two `NEXT_PUBLIC_SUPABASE_*` values in Fly secrets/build args for deployment.
- Advisor performance notes (INFO only): `profiles.plan_id` foreign key has no index; `chart_layouts_user` unused so far. Left alone.
- Not yet done in the dashboard (cannot be set by tools here): Auth > URL configuration (site URL and redirect `/auth/callback`), email confirmation SMTP (default Supabase mailer is rate limited), Google provider credentials.
- NOT tested: sign-up, email verification, password reset and cloud sync against this project. Next action: set Auth URLs, run `npm run dev`, sign up, confirm a `profiles` row appears and a layout saves.
- Branch `security-fixes` is checked out locally with the new migration file uncommitted; nothing pushed.
