# To do

In priority order. Update after every piece of work.

## Now

- [ ] Fetch `feature/pinets-integration`, run `npm install` to regenerate package-lock, then typecheck/tests/build; fix failures.
- [ ] Validate PineTS adapter conversion for plots, shapes, inputs, alert events, strategy fills and equity against actual 0.14.0 runtime output.
- [ ] Add Pine-aware CodeMirror linting and completions; remove old parser diagnostics from the editor when PineTS-native sources are used.
- [ ] Confirm `request.security()` uses same-broker data or returns an explicit unavailable error; no cross-provider fallback.
- [ ] Browser/e2e test worker execution and script-to-chart/settings/tester flows.
- [ ] Pair news, deployment guide, owner checks, drawing browser tests (see prior handoff history).

## Before launch

- [ ] Assess AGPL-3.0 requirements for source distribution/network interaction; include complete license and corresponding source.
- [ ] Obtain market data licences for public display.
- [ ] Owner: run live provider check and configure Supabase.
- [ ] Server-side alerts, CSP, monitoring, Firefox/Safari, accessibility and load testing.

## Features still missing

- [ ] PineTS parity gaps, reliable symbol/timeframe secondary contexts, plots with full visual fidelity and mark-to-market strategy equity.
- [ ] Scripts: formatting and broader editor tooling.
- [ ] Other established roadmap items (ICT/SMC studies, volume profile, community, calendar results, reports, extended sessions).
