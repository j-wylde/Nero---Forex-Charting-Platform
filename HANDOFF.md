# Handoff

Updated 1 December 2026, about 09:55 Africa/Lagos. **Check the code before trusting this file.**

## Repository state

- GitHub `main` holds all finished work; push access works (Claude GitHub App). Run `git log` for the list. Nothing is waiting to be committed or pushed.
- Newest feature commits on 1 December: arrow keys and Visibility tab, object tree, hand cursor and draggable dialogs, template delete, market panel.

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
| 4 | Pair news: from that panel open a list of related news (time, symbols, headline, source), click to read an article view. Use a real feed (Finnhub, Marketaux, Benzinga, Quartr, Polygon were suggested). TradingView's paywall box is not wanted | **Researched, not built** |
| 5 | Object tree panel (with Data window tab) in the right sidebar: rows for indicators, main series and drawings with hide, lock, delete | **Done**, unit and browser tested. New side-panel tab; the bottom panel uses the same two components |
| 6 | Answer: where to deploy, Vercel or Netlify? | Not answered |

Added by the owner at 09:14 the same day:

| # | Request | State |
|---|---|---|
| 7 | Every draggable object, setting or bar shows the "hand" cursor | **Done**, browser tested: drawings and their handles, chart panning, alert lines, panel edges, pane dividers, watchlist rows and headings, sliders, floating toolbars, dialog headers. Price and time scales keep the library's resize arrows |
| 8 | A working delete icon for every saved drawing template ("Save as template") | **Done**, browser tested. "Templates" menu in drawing settings; each row applies or deletes |
| 9 | Settings dialogs and overlay bars can be dragged | **Done**, browser tested: every dialog moves by its header and stays on screen (backdrop clears once moved; opens centred again next time). Replay bar can be pulled over the chart and docked again. Floating toolbars were already draggable |

Also asked: keep these handoff files current in case a usage limit is hit.

Order of work: 5 (object tree), 7, 8, 9, 3, 4, 6. Push to `main` after each finished, tested piece.

**Next action:** request 4 (news). Research and the agreed design are in [docs/news-research.md](docs/news-research.md); no news code exists yet. Then request 6 (deployment advice, not yet researched).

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

No confirmed open bug. Unverified: live Capital.com watchlist quotes, Deriv live stream, calendar feed, Supabase, touch long press for the right-click menu, Firefox and Safari. A selected drawing's floating toolbar can cover labels near the bottom of the chart (it can be dragged away).

## Failed approaches and traps

- Dukascopy as a data source: advised against; no code.
- `npm run lint` does not exist.
- A stray `cat >> /dev/null` in a script waits on stdin and times the command out.
- Watchlist columns were cut off until the grid used `minmax`.
- The price-scale "+" crosshair guide drifted until the position was re-read on the next animation frame.
- Capital.com quotes were empty because the wrong reply field was read.
- In browser tests, a position placed at the left of the screen reads "Not filled" (its window has ended), not "Pending".
- Push was refused until the Claude GitHub App was installed on the repository.

## Files changed

Use `git show --stat 06d02be` and `git log`. Nothing has been deleted.
