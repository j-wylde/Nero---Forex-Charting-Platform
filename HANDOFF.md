# Handoff

Updated 2 December 2026, about 00:50 Africa/Lagos. **Check the code before trusting this file.**

## Repository state

- GitHub `main` holds all finished work; push access works (Claude GitHub App). Run `git log` for the list. Nothing is waiting to be committed or pushed.
- Newest work (2 December): cursor rework, template text fix, News. See the table "The owner's requests of 2 December".

## The owner's requests of 2 December

| # | Request | State |
|---|---|---|
| A | Cursor showed only the hand, even over watchlist pairs and drawing handles. Use the right cursor everywhere (resize arrows when widening a rectangle) | **Done**, unit-free (visual) so covered by browser tests. Drawing handles: `DrawingLayer.handleCursor` gives `nwse/nesw-resize` for corners, `ns/ew-resize` for sides, `ew-resize` for a position tool's width, `ns-resize` for stop/target and horizontal lines, `move` over a drawing body and while dragging it, `pointer` over a locked drawing, `crosshair` on empty chart and while placing, `grabbing` only while panning the chart. Alert lines `ns-resize`. Panel dividers `col/row-resize`, indicator pane dividers keep the library's `row-resize`. Watchlist rows, headings and sliders `pointer`. Dialog headers and toolbar grips `move`. Floating bars no longer show a hand over their whole body. Browser steps: "each thing shows the cursor that matches what it does", "resizing a rectangle shows resize arrows, not a hand" |
| B | Saving a tool (with text) as a template lost the text | **Done**, unit and browser tested. `DrawingTemplate.text` (optional, validated in `isTemplate`); `saveTemplate` stores it, `applyTemplate` restores it. A template saved without text leaves the target's own text alone; older saved templates still load. Steps: "a template keeps the text written on the drawing"; unit: "keeps the words written on a drawing in its template" |
| C | Finish News (request 4 of 1 December), all working and professional | **Done**, unit and browser tested against local stand-ins, **not live**. See [docs/news-research.md](docs/news-research.md) "As built". Needs the owner's free `FINNHUB_API_KEY` and/or `MARKETAUX_API_TOKEN`; without keys USD and EUR markets still show the Fed and ECB feeds and other markets say which key to add |
| 6 (1 Dec) | Where to deploy, Vercel or Netlify | **Still not answered** |

A bug found by the new browser test while building News: the server cached a category feed *after* filtering it for the first market that asked, so the next market in the same category got the wrong stories. Fixed (cache holds the unfiltered reply); regression unit test "shares one category feed between markets".

Latest test state: `npm run typecheck` passed, 440 unit tests in 17 files passed, `npm run build` passed, 77 Chromium steps passed (local stand-ins). Not tested: live Finnhub, Marketaux, Fed, ECB; Firefox, Safari; touch devices for the new cursors (touch has no pointer cursor).

Files changed: `src/chart/DrawingLayer.ts`, `src/chart/AlertLines.ts`, `src/app/globals.css`, `src/components/ui/Dialog.tsx`, `src/components/terminal/{AlertOverlay,ResizeHandle,Watchlist,DrawingEditor,FavoriteToolbar,ReplayBar,RightSidebar,SymbolSummary}.tsx`, `src/lib/drawings/model.ts`, `src/store/workspace.ts` (template text, `news` right tab), new `src/lib/news/feed.ts`, `src/lib/market/server/news.ts`, `src/app/api/market/news/route.ts`, `src/components/news/*`, `src/store/news.ts`, `src/lib/feed/api.ts`, `.env.example`, `scripts/check-providers.mjs`, tests (`tests/news.test.ts`, `tests/drawing-tools.test.ts`, `tests/e2e/*`).

**Found after rebasing onto the owner's own commits (Fly.io files, rename to ChartingPips, "Enable keyed providers in production"):** `keyedDataAllowed()` in `src/lib/market/providers/registry.ts` now always returns true, so two older tests fail on `main`: `tests/capital.test.ts` "is not used on a public deployment without the site password" and `tests/providers.test.ts` "blocks keyed data on a public production deployment". They are not caused by the 2 December work (440 passed before the rebase; 438 after). Not changed, because it is the owner's decision and touches product rule 9 (data licences) and the Capital.com key. **Owner to decide:** keep keyed data public (then update those two tests and `docs/risks.md`) or restore the gate. After the rebase, typecheck and unit tests were run; the browser suite and build were run only before it.

**Next actions:**
1. Owner: pull, add news keys to `.env.local`, run `npm run check:providers` on a normal connection, then look at News with real stories. Report anything that differs (field names, empty results, terms).
2. Answer the deployment question (Vercel or Netlify; the app needs a host that keeps the `/api/market/stream` relay open) and write the guide.
3. Continue with `TODO.md`.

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
