# Handoff

Updated 2 December 2026, about 00:50 Africa/Lagos. **Check the code before trusting this file.**

## Drawing modifier keys (3 December, second batch; from the owner's TradingView shortcut screenshots)

Done in `DrawingLayer`: **Shift** while drawing a rectangle makes a square, an ellipse a circle (equal width and height on screen); **Shift + drag a drawing** moves it only across or only up/down (Shift + press on empty chart still measures); **Ctrl/Cmd + drag a drawing** leaves it and drags a copy (the copy is added, as one undo step, only once it has moved; a plain Ctrl+click adds nothing); **Ctrl/Cmd while placing or moving a point** flips the magnet for that point (`anchor`, `this.ctrl`). Browser test: Shift square, Shift+drag keeps prices and moves, Ctrl+drag makes a copy and leaves the original. **Not browser tested:** the Ctrl magnet flip. **Not implemented:** Ctrl+click multi-select (selection is a single id in the whole store: needs a design), Ctrl + eraser partial erase, Ctrl+Alt+H hide all, Gann box (no such tool), Shift constraint while dragging a handle of an existing drawing.

## Shift while drawing (3 December)

Holding Shift while placing the next point of any multi-click drawing locks it to the nearest multiple of 45° from the previous point (`DrawingLayer.aim`): exactly horizontal (same price), vertical (same time) or diagonal. Browser tested for the trend line (horizontal and diagonal); listed in the shortcuts dialog. **Ctrl is not implemented**: TradingView's help page documents only Shift, and I could not verify what Ctrl does there. Owner: describe what Ctrl does (or send a screenshot) and it can be added. Shift is read on mouse move and click, so pressing it without moving the mouse updates the preview at the next move. Not applied while dragging a handle of an existing drawing.

## Added 3 December: Pine adapter audit and zoom fixes

**Indicators on PineTS.** `tests/pine-indicators.test.ts` runs 33 built-in indicators written as Pine v6 (Volume, OBV, MFI, CMF, VWAP, the averages, Supertrend, Ichimoku, SAR, Alligator, ADX, Aroon, RSI, TDI, MACD, Stochastics, CCI, Momentum, ROC, Williams %R, Bollinger, Keltner, Donchian, ATR, StdDev, HV, FVG, Sessions) through `runPineScript`; Volume, OBV, MFI and RSI are also compared number for number with the native indicator. All pass. The real defects were in the output adapter `chartOutput` (`pinets-runner.ts`): PineTS's internal `__labels__`/`__lines__`... keys were plotted as empty series, unnamed plots were titled `#0`, `hline` was drawn as a line instead of a level, and `bgcolor` became a bogus plot. Fixed: internal keys skipped, unnamed plots become `Plot N`, `hline` becomes `levels`, `bgcolor` becomes `backgrounds`. **Still not drawn** (a warning says so): `fill()`, `barcolor()`, `plotcandle()/plotbar()`. Built-in indicators in the app remain the native TypeScript ones; only user/template scripts use PineTS.

**Zoom bugs.** (1) Choosing a tool from the favourites bar zoomed the chart out: I could not reproduce it in the test browser; the likely cause was `setDrawingState` re-applying the full chart options on every tool change, so it now updates only the crosshair (`applyCrosshair`). The chart publishes its view as `data-view` (visible range and price range) for the new browser step. **If the owner still sees it, it is not fixed**; ask for the steps. (2) With a tool held, the price axis, time axis and wheel did nothing: `DrawingLayer.lockScroll` now blocks only dragging the chart body (a drag draws) and touch panning; the scales stay usable, and everything is held only during a gesture (moving a drawing, eraser, ruler). The held-tool Templates bar moved from top centre to under the header at the left, because it covered the OHLC chip.

## Added after the six fixes (2 December, evening): tick-stream futures and the article reader

**Tick-stream (futures) — implemented, tested against local stand-ins only, never against the live service** (no key was available here; the sign-up page, docs and endpoints were read on 2 December 2026).
- Provider id `tickstream`, symbols `TICKSTREAM:ES` etc. (42 futures from `FUTURES` in `src/lib/market/tickstream/protocol.ts`; FDAX is historical-only at the vendor and left out; ETFs and indices skipped because they already exist at other brokers). New category "Futures" for rates; the others use Indices, Commodities, Metals, Forex, Crypto.
- The API has **no candle endpoint**: `GET /v1/ticks` (trades, 7 days) is paged newest first, built into 1-minute bars (`barsFromTrades`), longer timeframes by the existing aggregator. **No daily/weekly bars** (refused as unsupported, nothing faked). A response cut off at 100,000 trades loses its oldest minute, which is dropped.
- Live: one shared server-side websocket (`server/tickstreamStream.ts`; the free plan allows one connection and 10 symbols), relayed to the browser as SSE ticks. The key is only a bearer header (REST) or the websocket query on the server; never `NEXT_PUBLIC_`.
- Env: `TICKSTREAM_API_KEY`, `TICKSTREAM_PLAN=free|realtime` (free means prices 15 minutes old; the status label shows "15 min delayed" via `CandleResponse.delaySeconds`), `TICKSTREAM_HISTORY_DAYS`, `DISABLE_TICKSTREAM`, test overrides `TICKSTREAM_API_URL` / `TICKSTREAM_STREAM_URL`. Same gate as Capital.com: public deployments serve it only with `SITE_ACCESS_PASSWORD`.
- Quotes (`/quote`, one call per symbol) give price, bid and ask; **no daily change**, so the watchlist change columns are empty for futures.
- **Unverified against the live service:** the free plan's exact delay behaviour (the docs give no delayed flag, so the label follows `TICKSTREAM_PLAN`), `/ticks` access on the free key (docs say 7 days; the history page says API history needs a package), error bodies, contract-roll gaps on a chart. First thing to do with a key: `npm run dev`, open `TICKSTREAM:ES`, check the status label, history and live updates. `scripts/check-providers.mjs` does not yet cover it.
- **Licence:** see `docs/risks.md` (CME redistribution from $2,500/month; personal use behind the password only).
- Tests: `tests/tickstream.test.ts` (protocol, provider against a local HTTP and websocket server, delay label, refusal of daily bars, plan errors).

**Full article reader — implemented, unit and browser tested.** `GET /api/market/news/article?url=` (`server/article.ts`) reads a story our news feeds listed (any other address is refused), blocks private addresses (SSRF) and redirects to them, caps size and time, extracts text with `@mozilla/readability` + `linkedom` (`lib/news/article.ts`) and returns plain text blocks; the panel shows them instead of the "Read the full article" button, with a loading skeleton. A paywalled, blocked or unreadable page falls back to the service's summary, says why, and offers "Open at <publisher>". Cached 30 minutes. `NEWS_ALLOW_PRIVATE=1` is for the test suites only. **Copyright/terms caution** recorded in `docs/risks.md`: showing publishers' full text is the owner's request; Fed/ECB releases are the safest. Not tested against real publisher pages (the build machine cannot reach them): expect some to be paywalled or blocked, and some layouts to extract poorly.

## Repository state

- GitHub `main` holds all finished work; push access works (Claude GitHub App). Run `git log` for the list.
- Newest work (2 December, second session): the gate restored, PineTS merged, and the owner's six bug reports below. Check `git status` for anything not yet pushed.

## The owner's requests of 2 December (second message)

| # | Request | State |
|---|---|---|
| 1 | Restore the keyed-data gate, restore `docs/risks.md`, run the two failed tests | **Done.** `keyedDataAllowed()` in `registry.ts` is true outside production, and in production only when `SITE_ACCESS_PASSWORD` is set (`src/proxy.ts` then puts the whole site behind that password, any username). The password is a secret the owner makes up: `.env.local` locally, `fly secrets set` on Fly.io. Both tests pass again |
| 2 | Merge `feature/pinets-integration` (PineTS, AGPL, not a risk-doc item) | **Done**, merged into `main`. PineTS is the only script runtime (`runPineScript()` in `src/lib/script/script.worker.ts`; native `//@version=5/6` only). **Pinned 0.13.1, not 0.14.0**: 0.14.0 is only a git tag with no built package, which the Docker build cannot install. In 0.13.1 `run()` takes no options and there is no execution-timeout setter, so the Worker termination is the hard limit. The runner (`pinets-runner.ts`) applies the tester settings through `indicator.prop[...]`, slices the date range, renumbers trades. All templates start with `//@version=6`. 15 tests in `tests/pinets.test.ts`. Limits of the runtime: spread is not applied, risk-% sizing is not supported, background fills are partial, equity follows realised profit only, `request.security` is unverified. The legacy interpreter in `src/lib/script/lang/` is kept for old tests; **the editor's autocomplete and diagnostics may still use it and could flag valid v6 code. Not checked** |
| 3a | Black solid 1px border between main chart and indicator pane | **Done in code** (`ChartController`, `panes.separatorColor '#000000'`). Look at it in both themes: in the dark theme (`#101216`) it is a faint line by nature |
| 3b | Opacity for drawing colours like TradingView's colour popup | **Done**, unit and browser tested. New `ColorOpacityField` (`ui/ColorPicker.tsx`): swatch, palette, custom colour, opacity slider and % field, popover opens up or down by room. Used for every drawing colour in the settings dialog and in the floating toolbar (line colour, background colour, text, levels, target, stop, middle line). Line colours keep their opacity as `#rrggbbaa` (`lib/drawings/color.ts`, `withAlpha` understands both forms); the background colour edits `fillOpacity`. Picking another colour keeps the opacity |
| 3c | Double-tap the chart hides all indicators (main chart fullscreen) | **Done**, browser tested with the mouse (`dblclick`), plus a touch double-tap detector (**not tested on a real touch device**). It is a view setting of that pane only (`ChartPane` `focused`): nothing saved changes, a chip "Indicators hidden" shows and clicking it, double-tapping again, or adding an indicator brings them back. Ignored while a tool is held, during replay pick and while zooming. Double-click on a drawing still opens its settings |
| 3d | Templates choice for the highlighted tool | **Done**, unit and browser tested. `DrawingTemplatesMenu`: "Save drawing template as…", "Apply default drawing template", then the saved templates of that tool (apply, delete). On the selected drawing's floating toolbar it acts on the drawing; while a tool is held (nothing selected) a small bar at the top centre of the chart acts on the next drawing (`applyTemplateToTool`, `resetToolDefaults`, `saveToolTemplate`). A template's saved text is applied to existing drawings only, not seeded into the next new drawing |
| 3e | Drag each favourite tool to another place on the favourites toolbar | **Done**, browser tested. Press a tool and slide sideways (the pointer is captured by the bar only once it is a drag, so plain clicks still select the tool); keyboard: focus a tool, Alt+Left or Alt+Right. Order is saved (`moveFavoriteTool`, `favoriteTools` was already persisted) |
| 3f | Rename ForexCharts to ChartingPips | **Done** for everything the user or a header sees (toolbar logo, sign-in shell, About, alert text, Basic-auth realm, User-Agent strings, README, CLAUDE.md, migration comment, check script). **Left unchanged on purpose:** the `forexcharts.*` localStorage keys, the `forexcharts-alerts` lock name and `docs/product-brief.md` (a verbatim copy of the owner's claude.ai project text). Renaming the keys would silently drop every saved workspace on upgrade; if the owner wants them renamed, it needs a one-off migration that copies the old keys |
| 6 (1 Dec) | Where to deploy, Vercel or Netlify | **Still not answered** |

Test state after these changes: `npm run typecheck` passed; unit tests passed (see below for the last count); `npm run build` passed; Chromium suite 80 steps passed (460 unit tests). Not tested: live Finnhub, Marketaux, Fed, ECB; Firefox, Safari; real touch devices; PineTS 0.14.0.

Earlier 2 December results (kept for reference): cursor rework (`DrawingLayer.handleCursor` etc.), template text (`DrawingTemplate.text`), News ([docs/news-research.md](docs/news-research.md) "As built"; needs the owner's free `FINNHUB_API_KEY` / `MARKETAUX_API_TOKEN`; without keys USD and EUR markets still show the Fed and ECB feeds). A bug the News browser test found: the server cached a category feed after filtering it for the first market; fixed, with a regression unit test.

Files changed in this session: `src/chart/ChartController.ts`, `src/chart/theme.ts`, `src/lib/drawings/color.ts` (new), `src/components/ui/ColorPicker.tsx`, `src/components/terminal/{ChartPane,DrawingEditor,DrawingSettings,FavoriteToolbar,TopBar}.tsx`, `src/components/terminal/DrawingTemplatesMenu.tsx` (new), `src/store/workspace.ts`, the PineTS files (`src/lib/script/*`, `package.json`, lock file, `AGENTS.md`, `THIRD_PARTY_NOTICES.md`, `docs/architecture.md`), the rename (see 3f), `tests/drawing-tools.test.ts`, `tests/drawing-colour.test.ts` (new), `tests/pinets.test.ts` (new), `tests/e2e/{features,tools,extras}.mjs`.

**Next actions:**
1. Owner: pull, set `SITE_ACCESS_PASSWORD` for any public deployment, add news keys, run `npm run check:providers` on a normal connection.
2. Check the script editor's autocomplete and error markers against Pine v6 (see request 2).
3. Answer the deployment question (Vercel or Netlify; the app needs a host that keeps the `/api/market/stream` relay open).
4. Continue with `TODO.md`.

## Older test state (`d1555fe`; the latest is under the request tables)

| Check | Result |
|---|---|
| `npm run typecheck` | Passed |
| `npm test` | Passed, 407 tests in 14 files |
| `npm run build` | Passed |
| `npm run test:e2e` | Passed, 67 steps, Chromium, local stand-in brokers |
| Screenshots checked | Dark, light, phone, new tools, ray text, position, right-click menu (a selection, not every one) |
| Live brokers, Firefox, Safari | Not tested |

## Current work: the owner's requests of 1 December, 03:56

Screenshots were of TradingView; match the behaviour, keep our own look and icons.

| # | Request | State |
|---|---|---|
| 1 | Arrow keys (up, down, left, right) move a drawn tool | **Done**, browser tested. One bar or one pixel; Shift moves ten |
| 2 | "Visibility" tab in drawing settings: per interval group (seconds, minutes, hours, days, weeks, months, ranges) with checkbox, min/max and slider; Cancel and Ok buttons | **Done**, unit and browser tested. No "Ticks" row (the app has no tick charts); "Range charts" switch instead of a range slider |
| 3 | The symbol data panel under the watchlist can be dragged taller to show more (price, status, news card, seasonals chart) | **Done**, unit and browser tested. Drag the grip to resize; ranges, performance, seasonals and a "More seasonals" dialog, all from the broker's daily bars; hidden during replay. The news card comes with request 4. **Not checked with live brokers** |
| 4 | Pair news: from that panel open a list of related news (time, symbols, headline, source), click to read an article view. Use a real feed (Finnhub, Marketaux, Benzinga, Quartr, Polygon were suggested). TradingView's paywall box is not wanted | **Done 2 December** (see request C above) |
| 5 | Object tree panel (with Data window tab) in the right sidebar: rows for indicators, main series and drawings with hide, lock, delete | **Done**, unit and browser tested. New side-panel tab; the bottom panel uses the same two components |
| 6 | Answer: where to deploy, Vercel or Netlify? | Not answered |

Added by the owner at 09:14 the same day:

| # | Request | State |
|---|---|---|
| 7 | Every draggable object, setting or bar shows the "hand" cursor | **Superseded 2 December**: the owner found the hand misleading (request A above) and the cursors now match the action |
| 8 | A working delete icon for every saved drawing template ("Save as template") | **Done**, browser tested. "Templates" menu in drawing settings; each row applies or deletes |
| 9 | Settings dialogs and overlay bars can be dragged | **Done**, browser tested: every dialog moves by its header and stays on screen (backdrop clears once moved; opens centred again next time). Replay bar can be pulled over the chart and docked again. Floating toolbars were already draggable |

Also asked: keep these handoff files current in case a usage limit is hit.

Order of work: 5 (object tree), 7, 8, 9, 3, 4, 6. Push to `main` after each finished, tested piece.

**Next action:** see the 2 December section above.

At about 09:55 a tool reported the account's 5-hour usage limit as reached (resets 14:10 Africa/Lagos). Everything finished up to then is committed and pushed.

Latest test state (requests 1, 2, 3, 5, 7, 8, 9): typecheck passed, 426 unit tests passed, build passed, 74 browser steps passed (Chromium, local stand-ins).

Also fixed with them: drawing something while "Hide all drawings" was on replaced every saved drawing on that market with the new one.

## Fixed on 1 December (found by the new browser tests)

1. Interval, symbol search and indicator dialogs did not focus their input, so typing went nowhere. `Dialog` now focuses the element marked `data-autofocus` after opening. Plain `autoFocus` does not work inside this dialog.
2. The chart jumped back towards the newest bar when the pointer type or another chart option changed (older bug). `rightOffset` is now set only when the chart is created.
3. Browser tests still used the old toolbar button names.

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
| **Ray/line text "right, middle" not reaching the price scale** | Fixed, unit and browser tested |
| **Position tool shows an open trade before price reaches entry** | Fixed, unit and browser tested |
| Professional, modern, animated UI and full trading tools | New drawing tools, right-click menu, axis labels, shortcuts, interval dialog, tooltips, animations, settings tabs, templates. Unit and browser tested. Not every tool has its own browser step |

## Next actions, in order

1. Run `git pull`, then verify with `npm run typecheck`, `npm test`, `npm run build`.
2. Ask the owner to check both reported bugs, run `npm run check:providers` on a weekday, and report anything that differs with live data.
3. Continue with `TODO.md`.

## Known bugs and unverified behaviour

No confirmed open bug. Unverified: live Finnhub, Marketaux, Fed and ECB news; live Capital.com watchlist quotes, Deriv live stream, calendar feed, Supabase, touch long press for the right-click menu, Firefox and Safari. A selected drawing's floating toolbar can cover labels near the bottom of the chart (it can be dragged away).

## Failed approaches and traps

- Dukascopy as a data source: advised against; no code.
- 1 December: a hand cursor on everything draggable. Wrong: it hid what a click does and showed a hand over watchlist rows and rectangle sides. Replaced 2 December.
- Caching a news category feed after filtering it for one market (wrong stories for the next market). Fixed.
- Browser test: clicking a drawing after `page.reload()` at its old screen position missed it (the view resets); tests read what is stored instead.
- `npm run lint` does not exist.
- A stray `cat >> /dev/null` in a script waits on stdin and times the command out.
- Watchlist columns were cut off until the grid used `minmax`.
- The price-scale "+" crosshair guide drifted until the position was re-read on the next animation frame.
- Capital.com quotes were empty because the wrong reply field was read.
- In browser tests, a position placed at the left of the screen reads "Not filled" (its window has ended), not "Pending".
- Push was refused until the Claude GitHub App was installed on the repository.

## Files changed

Use `git show --stat 06d02be` and `git log`. Nothing has been deleted.
