# Handoff

Updated 2 December 2026. **Repository state and changes below refer to `feature/pinets-integration`; verify with the branch history and status before continuing.**

## Current task: make PineTS the app's default script runtime

- Owner authorized PineTS under AGPL for this personal project and explicitly requested it become the default for all scripts, with the old engine commented out/disabled. Changes are being made only on `feature/pinets-integration`, not `main`.
- PineTS 0.14.0 is selected; native versioned Pine is routed through `runPineScript()` in the Web Worker. Markerless scripts are rejected. The legacy interpreter remains in the source tree for existing unit tests/reference but is no longer called by the app worker.
- Adapter maps PineTS plots, inputs, alert events, and closed strategy trades into the app's current result contracts. Background fills and proper mark-to-market strategy equity are not yet fully adapted.
- PineTS uses verified generated-code compilation internally. Invocation remains in the isolated worker with its hard termination timeout and PineTS loop/deadline limits. This is an explicit exception to the earlier no-`Function` rule, restricted to PineTS's native-Pine compiler path.
- Dependency and implementation are not locally installable/testable through this GitHub-only environment. Before merging: fetch branch, run `npm install` (ensure package-lock updated), `npm run typecheck`, `npm test`, `npm run build`, then validate browser Worker operation and screenshots. Test file authored but not executed.

## Files changed on branch

- `package.json`: add exact `pinets@0.14.0` dependency.
- `src/lib/script/pinets-runner.ts`: PineTS adapter, input/plot/alert/strategy conversion, caps, limits.
- `src/lib/script/script.worker.ts`: route application script executions through the PineTS adapter.
- `tests/pinets.test.ts`: intended integration coverage (not run).
- `THIRD_PARTY_NOTICES.md`: PineTS source/license notices.
- `HANDOFF.md`, `PROJECT_STATUS.md`, `TODO.md`, `docs/architecture.md`: record behavior, limitations and verification steps.
- `AGENTS.md`: clarify security exception for verified native-Pine compilation inside the isolated Worker.

## Remaining / known issues

1. `package-lock.json` still needs regeneration with `npm install` on a machine with npm/network access; do not use `npm ci` until lock is refreshed.
2. Run full checks and repair compile/type/test failures.
3. Validate `request.security` against this app's broker bars: PineTS receives the supplied series only. No PineTS external market provider is configured, so unsupported secondary data must fail clearly and never silently use another data source.
4. Improve output conversion for dynamic shapes, `hline`, background fills and strategy equity mark-to-market; compare actual PineTS result shape after local dependency install.
5. Update editor syntax/autocomplete/linter to use Pine mode rather than the old custom parser before claiming complete editor parity.
6. App data timestamps are seconds; PineTS input/output uses milliseconds, so preserve and test conversion carefully.
7. Verify AGPL notices and source availability obligations for any distribution/remote use.

## Exact next action

Fetch this branch and install dependencies to regenerate `package-lock.json`; then run typecheck/tests/build and fix the first failure. Do not merge into `main` until those pass and the browser/e2e flows are checked.
