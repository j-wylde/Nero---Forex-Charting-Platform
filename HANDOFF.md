# Handoff

Updated 1 December 2026, 03:00 Africa/Lagos. **Check the code before trusting this file.**

## Repository state

- GitHub `main` was at `d7ca1ce` (30 November). It does **not** contain any change listed below.
- Claude could clone it but **push was refused**: the Claude GitHub App has no write access (owner can fix this at https://github.com/apps/claude/installations/select_target, or by reconnecting GitHub at https://claude.ai/customize/connectors?auth_start=github&auth_start_force=1).
- So the newest code is the zip the owner received on 1 December. Until it is pushed, treat the zip as newer than GitHub. After pushing, update this section.

## Test state of this code

| Check | Result |
|---|---|
| `npm run typecheck` | Passed |
| `npm test` | Passed, 407 tests in 14 files |
| `npm run build` | Passed |
| `npm run test:e2e` | **Not run** since the drawing-tool and UI changes below. It last passed (59 steps) before them |
| Screenshots checked | **Not** for the latest changes |
| Live brokers | Not checkable from Claude's workspace; see `PROJECT_STATUS.md` |

## What was asked (30 November) and its state

| Request | State |
|---|---|
| Deriv cut-off candle | Fixed, unit tested |
| Capital.com watchlist price, change, change % empty | Fixed, unit tested. **Needs live check** (`npm run check:providers`) |
| Draggable alert lines with delete button | Built, browser tested |
| Favourite tools toolbar (including cursor modes) | Built, browser tested |
| Tight watchlist spacing and sections | Built, browser tested. Needs migration `0004` with Supabase |
| TradingView's line tools; parallel channel only | Built, browser tested |
| Import and export icons swapped | Fixed |
| Larger icons, neater UI | Done, then extended with the polish below |
| Watchlist prices hidden in bar replay | Watchlist is tucked away in replay, can be reopened, prices keep updating. Browser tested |
| Crosshair disappearing on the price-scale "+" | Fixed, browser tested |
| **Ray/line text "right, middle" not reaching the price scale** | Fixed, unit tested, not browser tested |
| **Position tool shows an open trade before price reaches entry** | Fixed, unit tested, not browser tested |
| Professional, modern, animated UI and full trading tools | New drawing tools, right-click menu, axis labels, shortcuts, interval dialog, tooltips, animations, settings tabs, templates. Unit tested and compiles; **not browser tested** |

## Next actions, in order

1. `npm run build && npm run test:e2e`. Expected failure: `tests/e2e/run.mjs` clicks a button named exactly `Text`; the toolbar group is now named `Draw: text` and its flyout `Text tools`.
2. Check by browser: typing digits then Enter in the interval dialog (the native dialog may focus Close instead of the input); right-clicking an inactive chart in a multi-chart layout; placing multi-point tools, path and brush.
3. Add browser steps for the new features and look at the screenshots (dark, light, phone).
4. Update this file, `PROJECT_STATUS.md` and `TODO.md`; deliver; push if allowed.

## Known bugs and unverified behaviour

No confirmed open bug. Items in step 2 are unverified.

## Failed approaches and traps

- Dukascopy as a data source: advised against; no code.
- `npm run lint` does not exist.
- A stray `cat >> /dev/null` in a script waits on stdin and times the command out.
- Watchlist columns were cut off until the grid used `minmax`.
- The price-scale "+" crosshair guide drifted until the position was re-read on the next animation frame.
- Capital.com quotes were empty because the wrong reply field was read.

## Files changed since GitHub `d7ca1ce`

`A` added, `M` modified. Nothing was deleted. New documents (`CLAUDE.md`, `PROJECT_STATUS.md`, `HANDOFF.md`, `TODO.md`, `docs/product-brief.md`) and edits to `README.md` and `docs/roadmap.md` are included.

```
A .env.example
A src/chart/AlertLines.ts
A src/chart/shapes/ (6 files)
A src/components/icons/ (2 files)
A src/components/terminal/AlertOverlay.tsx
A src/components/terminal/ChartMenu.tsx
A src/components/terminal/FavoriteToolbar.tsx
A src/components/terminal/IntervalDialog.tsx
A src/components/terminal/ShortcutsDialog.tsx
A src/components/terminal/Splash.tsx
A src/components/terminal/SymbolSummary.tsx
A src/components/terminal/useRightPanel.ts
A src/components/ui/Tooltips.tsx
A src/lib/drawings/patterns.ts
A src/lib/watchlist.ts
A supabase/migrations/0004_watchlist_sections.sql
A tests/drawing-tools.test.ts
A tests/watchlist.test.ts
M scripts/check-providers.mjs
M src/app/globals.css
M src/chart/ChartController.ts
M src/chart/DrawingLayer.ts
M src/chart/drawShapes.ts
M src/chart/primitives.ts
M src/components/alerts/Toasts.tsx
M src/components/screener/Screener.tsx
M src/components/terminal/AccountMenu.tsx
M src/components/terminal/BottomPanel.tsx
M src/components/terminal/BrokerBadge.tsx
M src/components/terminal/ChartArea.tsx
M src/components/terminal/ChartPane.tsx
M src/components/terminal/DrawingEditor.tsx
M src/components/terminal/DrawingSettings.tsx
M src/components/terminal/DrawingToolbar.tsx
M src/components/terminal/ExportMenu.tsx
M src/components/terminal/LayoutMenu.tsx
M src/components/terminal/Legend.tsx
M src/components/terminal/PriceAxisAdd.tsx
M src/components/terminal/RangeBar.tsx
M src/components/terminal/ReplayBar.tsx
M src/components/terminal/RightSidebar.tsx
M src/components/terminal/SettingsDialog.tsx
M src/components/terminal/StatusBadge.tsx
M src/components/terminal/SymbolDetails.tsx
M src/components/terminal/SymbolSearch.tsx
M src/components/terminal/Terminal.tsx
M src/components/terminal/TerminalLoader.tsx
M src/components/terminal/TopBar.tsx
M src/components/terminal/Watchlist.tsx
M src/components/terminal/useShortcuts.ts
M src/components/ui/ColorPicker.tsx
M src/components/ui/IconButton.tsx
M src/components/ui/Menu.tsx
M src/lib/alerts/engine.ts
M src/lib/alerts/model.ts
M src/lib/drawings/geometry.ts
M src/lib/drawings/model.ts
M src/lib/drawings/text.ts
M src/lib/feed/ChartFeed.ts
M src/lib/market/providers/capital.ts
M src/lib/market/providers/deriv.ts
M src/lib/market/providers/types.ts
M src/lib/market/server/service.ts
M src/lib/persistence/sync.ts
M src/lib/watchlistFile.ts
M src/store/markets.ts
M src/store/runtime.ts
M src/store/workspace.ts
M tests/capital.test.ts
M tests/chart-extras.test.ts
M tests/database.test.ts
M tests/e2e/extras.mjs
M tests/e2e/features.mjs
M tests/e2e/fixtureServer.mjs
M tests/e2e/run.mjs
M tests/providers.test.ts
```
