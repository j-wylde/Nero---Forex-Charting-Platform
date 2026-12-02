# ChartingPips: instructions for every Claude account

@AGENTS.md

This project is continued by several Claude accounts. **None of them can see another's chat.** Everything needed to continue must be in this repository.

## Start of every session

1. Read, in order: `HANDOFF.md`, `PROJECT_STATUS.md`, `TODO.md`, then `docs/product-brief.md` (the owner's full brief and rules) as needed.
2. Confirm the real repository state (`git log`, `git status`, and compare with `HANDOFF.md`). If the owner attached a zip or newer files, find out which is newest before editing.
3. Verify, do not trust: run `npm run typecheck`, `npm test`, `npm run build`. Read the source you are about to change.
4. If there is unfinished or uncommitted work, tell the owner before changing it.

## Continuity rules

- Never rebuild, restart or redesign completed work unless the owner asks.
- Never remove working functionality to add something else. Keep the architecture and conventions unless a change is necessary, and record why.
- Never claim something works without testing it. Say exactly what was and was not tested.
- Record decisions, failed attempts and their reasons, open errors and dependencies in `HANDOFF.md` or `docs/`.
- Update the existing documents; do not rewrite them without need.

## Handover

You usually cannot see your own usage meter, so **do not wait for 90–95%**. After every finished piece of work:

1. Pause at a state that compiles.
2. Update `PROJECT_STATUS.md`, `TODO.md` and `HANDOFF.md` (task, done, files changed, partial, remaining, bugs, failed approaches, exact next action, tested status, uncommitted changes).
3. Check the documents against the code.
4. Commit and push if you are allowed to; otherwise give the owner the files or a zip and the Git commands. Do this early: work that stays in your workspace is lost.

## Git

- GitHub `j-wylde/Nero---Forex-Charting-Platform`, branch `main`, is the shared source of truth.
- No force push, history rewrite, branch deletion or other destructive command without explicit permission.
- Do not create unnecessary branches. One account works at a time.
- Small, descriptive commits. On 1 December the owner asked for finished, tested work to be pushed to `main` (no zip needed). Say what is and is not tested in the commit message.
- Never commit `.env`, `.env.local` or any key. `.gitignore` covers them; check `git status` anyway.

## The owner

- Frontend developer: React, Next.js, TypeScript, Tailwind CSS, VS Code.
- Delivery: push to GitHub; the owner pulls. Zip or single files only if pushing is impossible.
- Deadline pressure: fix reported bugs first, keep working features working.
- Reports bugs with TradingView screenshots as the behaviour to match. Match the workflow, keep **our own name, colours and icons**. Never copy TradingView's logo, icons, assets or code.

## Product rules (never break)

1. No static or dead UI. No button that does nothing. Label anything partial.
2. Real market data only. Never generate, fill or fake prices. Always show the source and its state (live, delayed, closed, unavailable).
3. One series never mixes brokers (`BROKER:KEY`, no cross-broker failover).
4. API keys are server only, never `NEXT_PUBLIC_`. **The Capital.com key can place trades**: market-data requests only.
5. User scripts are interpreted in a Worker with limits. Never `eval` or `Function`.
6. No look-ahead in backtests or replay.
7. Handle loading, empty, error and disconnected states.
8. Do not claim Pine Script compatibility.
9. Free data keys do not grant redistribution rights (see `docs/risks.md`).

## Commands

```bash
npm install
npm run dev               # http://localhost:3000
npm run typecheck
npm test                  # vitest: unit, broker, feed, sync, database
npm run build
npm run test:e2e          # needs a build and Playwright with Chromium; uses local stand-in brokers
npm run check:providers   # live brokers; only works on a machine that can reach them
```

There is no lint script.

## Layout and conventions

Full description: `docs/architecture.md`.

```
src/app            routes and API handlers
src/chart          imperative chart (Lightweight Charts, drawing layer, shapes/)
src/components     React UI: terminal/, ui/, alerts/, icons/, screener/
src/lib            framework-free logic, unit tested (market, feed, drawings, indicators, script, alerts ...)
src/store          Zustand: workspace (persisted), runtime (not persisted), replay, markets
supabase           numbered SQL migrations with row level security
tests              vitest files and e2e/ (Playwright scripts)
```

- The chart lives outside React rendering; ticks must not re-render the UI.
- Inside `ui/Dialog`, mark the field to focus with `data-autofocus` (plain `autoFocus` is lost when the dialog opens).
- Browser tests are `tests/e2e/`: `run.mjs` plus `features.mjs`, `extras.mjs`, `tools.mjs`.
- A new persisted workspace field needs: default, sanitiser, `PERSISTED_KEYS`, and the preference keys in `lib/persistence/sync.ts`.
- A new drawing tool needs: type, meta and defaults in `lib/drawings/model.ts`; drawing and hit test in `chart/shapes/`; an icon in `components/icons/ToolIcons.tsx`; a toolbar group. `tests/drawing-tools.test.ts` then checks it automatically.
- Tooltips use `data-tip` (and `data-tip-side`), not `title`.
- Cursors say what a click does (not "draggable = hand"): `cursor-pointer` on clickable rows and buttons, `cursor-move` on a move grip or dialog header, `cursor-col-resize`/`cursor-row-resize` on dividers, `ns-resize` on alert lines, resize arrows on drawing handles (see `DrawingLayer.handleCursor`), and `grabbing` only while the chart itself is panned. Dialogs drag by their header (`ui/useDialogDrag`), floating bars with `ui/useDraggable`.
- News: provider text is data, never HTML; keys server-only; cache the provider's unfiltered reply and filter per market afterwards.
- Animations must respect `html[data-motion='off']` and `prefers-reduced-motion`.
