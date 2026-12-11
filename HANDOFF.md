# Handoff

## Latest task: terminal fixes from owner screenshots (11 December 2026)
**Done (typecheck, build and `npm test` pass: 621 tests incl. `tests/terminal-fixes.test.ts`):**
1. Favourites toolbar can be dragged onto the top bar and docks there (`favoriteDock: 'float' | 'header'`, persisted + synced). Drag it down out of the header, or use the dock/float buttons. Files: `FavoriteToolbar.tsx`, `TopBar.tsx` (`id="topbar"`, `data-drop` highlight), `store/workspace.ts`, `lib/persistence/sync.ts`.
2. Replay can be saved and resumed without saving the layout: "Save replay and exit" in the replay bar; "Resume saved" / "Discard" in the start picker. Stores symbol, timeframe, replay time, speed, practice trades and pending orders (`replaySave`, `lib/replay/save.ts`, `store/replay.ts`).
3. Crosshair time label stays visible over empty space past the newest or before the oldest bar (own DOM label in `ChartController.updateGhost`).
4. Intraday time labels in the current week read `Wed, 17:00` instead of `09 Dec, 17:00`; day tick marks use the weekday too. "Current week" is Monday to Sunday in the chart time zone and follows the replay clock while replaying (`ChartConfig.reference`, `chart/format.ts`). Daily and larger bars keep dates.
5. Journal: closed time, size, profit/loss per trade, net/gross P/L totals, CSV `profit_loss` column. P/L = price move x size in the quote currency, before costs (same basis as the practice balance).
6. Vertical line is drawn in every indicator pane (`DrawingLayer.paintVerticalLines`).
7. Bid/Ask boxes in the chart header can be hidden (x on the boxes, or Chart settings > Scales: `bidAskBox`).
8. TradingView logo on the chart is off (`attributionLogo: false`). The Lightweight Charts attribution stays on `/about` (account menu > About and licences) and `THIRD_PARTY_NOTICES.md`; keep it there to meet the Apache-2.0 notice.

**Not tested in a browser:** toolbar dock/undock drag, the crosshair label position, vertical line in indicator panes, replay resume flow. Only unit tests, typecheck and build ran. `npm run test:e2e` not run.
**Known limits:** vertical lines in indicator panes are display only (select and drag them in the price pane); hiding the bid/ask boxes uses the selected chart's settings; journal totals add trades of different quote currencies together.

## Previous task: MetaTrader bridge (11 December 2026)
Owner asked for any MT4/MT5 broker (e.g. Exness) to be chartable without a broker API; OANDA and Twelve Data were scrapped (never committed).

**Done and tested:** protocol, hub, auth/limits, `/api/bridge/sync` + `/result`, provider `mt` (history, quotes, SSE stream), catalogue, status `terminals`, proxy exemption. `tests/bridge.test.ts` (29 tests), full suite 607 pass, typecheck and build pass, plus a smoke run of the built server with a curl stand-in EA (candles and quotes served; bad token 403; markets still need Basic auth).
**Not tested:** `mt-bridge/NeroBridge.mq5` / `.mq4` have never been compiled or run in a real terminal. No UI for connection setup (needs the ui-consistency flow). Not run: e2e, `check:providers`.
**Next action:** owner compiles the EA, sets `MT_BRIDGE_TOKEN`, attaches it, and reports compile errors or clock/symbol problems. Then: a "Connect MetaTrader" status/setup view, `check:providers` entry.
Design notes: `docs/data-providers.md` (MetaTrader section), `mt-bridge/README.md`. Weekly/monthly are aggregated (UTC aligned). MT4 offset cannot be measured when the market is closed (falls back to UTC, flagged).
