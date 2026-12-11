# Handoff

## Latest task: MetaTrader bridge (11 December 2026)
Owner asked for any MT4/MT5 broker (e.g. Exness) to be chartable without a broker API; OANDA and Twelve Data were scrapped (never committed).

**Done and tested:** protocol, hub, auth/limits, `/api/bridge/sync` + `/result`, provider `mt` (history, quotes, SSE stream), catalogue, status `terminals`, proxy exemption. `tests/bridge.test.ts` (29 tests), full suite 607 pass, typecheck and build pass, plus a smoke run of the built server with a curl stand-in EA (candles and quotes served; bad token 403; markets still need Basic auth).
**Not tested:** `mt-bridge/NeroBridge.mq5` / `.mq4` have never been compiled or run in a real terminal. No UI for connection setup (needs the ui-consistency flow). Not run: e2e, `check:providers`.
**Next action:** owner compiles the EA, sets `MT_BRIDGE_TOKEN`, attaches it, and reports compile errors or clock/symbol problems. Then: a "Connect MetaTrader" status/setup view, `check:providers` entry.
Design notes: `docs/data-providers.md` (MetaTrader section), `mt-bridge/README.md`. Weekly/monthly are aggregated (UTC aligned). MT4 offset cannot be measured when the market is closed (falls back to UTC, flagged).
