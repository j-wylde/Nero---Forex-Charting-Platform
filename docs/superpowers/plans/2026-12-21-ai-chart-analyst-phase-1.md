# AI Chart Analyst, Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the Analyst side-panel with a tested, replay-safe detection engine for structure, candle patterns, supply/demand, fair value gaps, order and breaker blocks, liquidity, premium/discount and key levels, plus "Draw on chart" and an optional server-side Claude explanation.

**Architecture:** A pure engine in `src/lib/analysis` turns closed candles into `Finding[]` with evidence; modules sit behind one registry. The panel runs it on demand and on bar close over `controller.bars` cut to closed bars. "Draw on chart" maps findings to ordinary drawings through `createDrawing` and `commitDrawings`. An optional route sends findings (never candles) to Claude.

**Tech Stack:** TypeScript, Vitest, Zustand, Next.js route handlers, existing drawing system, `@anthropic-ai/sdk` (server only; add only in Task 10).

**Spec:** `docs/superpowers/specs/2026-12-21-ai-chart-analyst-design.md`. **Scope:** this plan is Phase 1 only. Phase 2 (chart patterns) and Phase 3 (ICT models, BTMM) each get their own plan once Phase 1 ships; they only add modules to the registry from Task 6.

## Global Constraints

- Real data only; the analyst reads the chart's own broker candles; one series never mixes brokers.
- Keys are server only, never `NEXT_PUBLIC_`; the model key is `ANTHROPIC_API_KEY`.
- No look-ahead in replay or backtests: closed bars only.
- Handle loading, empty, error and disconnected states; no dead buttons; label anything partial.
- Nothing is drawn on the chart without the user asking.
- Every finding and the panel footer say "rule-based detection, not advice". No trade signals, no accuracy or win-rate claims.
- The chart lives outside React rendering: analysis runs on bar close and on demand, never per tick.
- A new persisted workspace field needs a default, a sanitiser, `PERSISTED_KEYS`, and the preference keys in `lib/persistence/sync.ts`.
- Tooltips use `data-tip`, not `title`; cursors say what a click does; animations respect `html[data-motion='off']` and `prefers-reduced-motion`.
- Own name, colours and icons; provider and model text is data, never HTML.
- Run `npm run typecheck`, `npm test`, `npm run build` before each commit that touches app code; do not claim anything works that was not run.

## Review Focus

1. Fewer bars than a module needs (0, 1, 2 bars): empty analysis with a note, no throw. Pinned in Task 6.
2. Zero-range bars (high equals low) and flat series: no NaN, no divide by zero, no findings from them. Pinned in Task 3 and Task 6.
3. The still-forming newest bar must never be analysed. Pinned in Task 9 (closed cut) and Task 6 (truncation equality).
4. Renko, Kagi and similar chart types: analyse source bars (`controller.bars`), not display bars; the panel says so. Pinned in Task 9.
5. Model output and bad request bodies: non-finite numbers, oversized finding lists and HTML in text are rejected or rendered as plain text. Pinned in Task 10.

---

## File Structure

```
src/lib/analysis/types.ts        Finding, Analysis, AnalysisInput, Module, Settings types
src/lib/analysis/swings.ts       atr(), swingPoints()
src/lib/analysis/structure.ts    market structure: trend, BOS, CHoCH, MSS
src/lib/analysis/candles.ts      candle patterns
src/lib/analysis/zones.ts        supply and demand zones
src/lib/analysis/orderBlocks.ts  order blocks, breaker blocks
src/lib/analysis/gaps.ts         FVG and inverse FVG (wraps lib/indicators/priceAction.fairValueGaps)
src/lib/analysis/liquidity.ts    equal highs/lows, sweeps
src/lib/analysis/levels.ts       premium/discount, previous day/week/month levels
src/lib/analysis/engine.ts       registry, analyse(), bias tally
src/lib/analysis/drawings.ts     findingToDrawings()
src/lib/analysis/explain.ts      request/response shapes and validation (shared by route and client)
src/app/api/analyst/explain/route.ts   server only
src/components/analyst/AnalystPanel.tsx, FindingRow.tsx, useAnalysis.ts
tests/analysis-*.test.ts, tests/fixtures/analysis.ts
```

Modified: `src/store/workspace.ts` (RightTab, settings), `src/lib/persistence/sync.ts`, `src/components/terminal/RightSidebar.tsx`, `src/lib/entitlements.ts`, `supabase/migrations/0007_analyst_limits.sql`, `tests/e2e/features.mjs`, `HANDOFF.md`, `PROJECT_STATUS.md`, `docs/architecture.md`.

---

### Task 1: Types, swings and ATR

**Files:** Create `src/lib/analysis/types.ts`, `src/lib/analysis/swings.ts`, `tests/fixtures/analysis.ts`; Test `tests/analysis-swings.test.ts`.

**Interfaces:**
- Produces (`types.ts`):
  - `type FindingModel = 'structure' | 'candle' | 'sd' | 'smc' | 'ict' | 'btmm' | 'pattern'`
  - `type Direction = 'bullish' | 'bearish' | 'neutral'`
  - `type FindingState = 'fresh' | 'tested' | 'mitigated' | 'invalidated'`
  - `interface Finding { id: string; model: FindingModel; kind: string; direction: Direction; startTime: number; endTime: number; levels: Record<string, number>; evidence: number[]; reason: string; confidence: 'low'|'medium'|'high'; confidenceWhy: string; state: FindingState }` (`evidence` = bar times)
  - `interface AnalysisInput { candles: Candle[]; timeframeSeconds: number; forexDay: boolean; higher?: Candle[] }`
  - `interface Settings { models: Record<FindingModel, boolean>; swingStrength: number; autoRun: boolean }` and `DEFAULT_SETTINGS` (all models on, `swingStrength` 3, `autoRun` true)
  - `interface Analysis { bias: Direction; biasWhy: string[]; findings: Finding[]; notes: string[] }`
  - `type AnalysisModule = (input: AnalysisInput, settings: Settings, ctx: Groundwork) => Finding[]`
- Produces (`swings.ts`): `atr(candles: Candle[], period = 14): number[]` (Wilder, `NaN` before `period`); `interface Swing { index: number; time: number; price: number; type: 'high' | 'low' }`; `swingPoints(candles: Candle[], strength: number): Swing[]`.
- Produces (`tests/fixtures/analysis.ts`): `series(spec: Array<[open, high, low, close]>, start = 0, step = 3600): Candle[]` (volume 10).

- [ ] **Step 1: Write the failing tests** in `tests/analysis-swings.test.ts`:
  - `swingPoints finds a high only after strength bars on both sides`: highs `[1,2,5,3,2,1,1]`, strength 2 → exactly one swing high at index 2, price 5.
  - `a swing is not reported until strength bars have closed after it`: same series cut to 4 bars → no swing.
  - `ties are not swings`: two equal highs side by side → none for that pair.
  - `atr is NaN before the period and positive after`; `atr of zero-range bars is 0, not NaN, once the period is reached`.
- [ ] **Step 2: Run** `npx vitest run tests/analysis-swings.test.ts` → FAIL (module missing).
- [ ] **Step 3: Implement** `swings.ts`. A swing high at `i` needs `high[i]` strictly greater than the `strength` highs before and after (mirror for lows). Wilder ATR over true range.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `git add src/lib/analysis tests/analysis-swings.test.ts tests/fixtures/analysis.ts && git commit -m "Analysis: types, swing points and ATR"`.

### Task 2: Market structure (trend, BOS, CHoCH, MSS)

**Files:** Create `src/lib/analysis/structure.ts`; Test `tests/analysis-structure.test.ts`.

**Interfaces:**
- Consumes: `Swing`, `swingPoints`, `atr`, `Finding`, `AnalysisInput`, `Settings`.
- Produces: `structureFindings(input: AnalysisInput, settings: Settings): Finding[]` and `trendAt(input: AnalysisInput, settings: Settings): Direction`. Kinds: `'bos' | 'choch' | 'mss'`, model `'structure'`.

Rules (record each in the finding's `reason`): trend is bullish after a higher high and higher low (mirror for bearish). **BOS** = a candle *close* beyond the last confirmed swing in the trend direction. **CHoCH** = a close beyond the last confirmed swing against the trend. **MSS** = a CHoCH whose breaking candle has range at least 1.5 × ATR(14). Levels: `{ broken: swing price }`; evidence: the swing bar and the breaking bar.

- [ ] **Step 1: Write failing tests**: `uptrend with a close above the last swing high gives a bullish bos`; `a wick above the swing high without a close does not`; `a close below the last higher low in an uptrend gives a bearish choch`; `a choch with a 2×ATR breaking bar is reported as mss, not choch`; `no swings gives no findings and does not throw`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** `structure.ts` walking bars once, using only swings confirmed at that bar (swing at `i` usable from bar `i + strength`).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** "Analysis: market structure".

### Task 3: Candle patterns

**Files:** Create `src/lib/analysis/candles.ts`; Test `tests/analysis-candles.test.ts`.

**Interfaces:**
- Produces: `candleFindings(input: AnalysisInput, settings: Settings): Finding[]`, model `'candle'`, kinds `'engulfing' | 'pinbar' | 'doji' | 'insidebar' | 'outsidebar' | 'morningstar' | 'eveningstar' | 'threesoldiers' | 'threecrows' | 'tweezertop' | 'tweezerbottom'`.

Rules: doji body ≤ 10% of range; pin bar wick ≥ 2 × body and ≥ 60% of range (bullish: long lower wick); engulfing: body fully covers the previous opposite-colour body; stars and three-bar patterns need the middle bar's body ≤ 30% of range; tweezers: equal highs/lows within 0.05 × ATR. Zero-range bars produce no finding. Only the last 200 bars are scanned.

- [ ] **Step 1: Write failing tests** (one hand-built fixture per kind, e.g. `bullish engulfing: body covers the previous red body`, `pin bar with a 3x lower wick is bullish`, `doji needs body <= 10% of range`) plus `a zero-range bar yields nothing and no NaN`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** pure per-index checks.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** "Analysis: candle patterns".

### Task 4: Supply/demand, order blocks, breaker blocks, FVG

**Files:** Create `zones.ts`, `orderBlocks.ts`, `gaps.ts` in `src/lib/analysis`; Test `tests/analysis-zones.test.ts`.

**Interfaces:**
- Consumes: `structureFindings` output (order blocks hang off BOS/MSS), `atr`, `fairValueGaps` from `@/lib/indicators/priceAction` (reused unchanged).
- Produces: `zoneFindings`, `orderBlockFindings(input, settings, structure: Finding[])`, `gapFindings` — all `(input, settings[, structure]) => Finding[]`.
  - Supply/demand: model `'sd'`, kinds `'supply' | 'demand'`; a base of 1 to 3 candles each with range below 0.6 × ATR, left by an impulse candle with body at least 1.5 × ATR; zone = base high to low; state `fresh` until price trades back in, `tested` after one touch, `invalidated` after a close through the far side.
  - Order block: model `'smc'`, kind `'orderBlock'`; the last opposite-colour candle before the displacement that produced a BOS or MSS; zone = that candle's high to low; `tested` once price reaches its midpoint, `invalidated` on a close beyond the far side. An invalidated block becomes a `'breakerBlock'` of the opposite direction.
  - Gaps: model `'smc'`, kinds `'fvg'` and `'ifvg'`; an FVG closed through by a candle *close* becomes an inverse FVG of the opposite direction.

- [ ] **Step 1: Write failing tests**: `a demand zone needs a quiet base then a 1.5 ATR impulse`; `a demand zone that price closes below becomes invalidated`; `the order block is the last red candle before the bullish BOS displacement`; `an order block closed through is reported as a breaker block of the opposite direction`; `a three-candle gap with a gap between candle 1 and 3 is an fvg with top and bottom`; `a close through an fvg produces an ifvg`; `zones are skipped when fewer than 20 bars`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** the three modules; keep each under about 150 lines.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** "Analysis: supply/demand, order blocks, breakers, gaps".

### Task 5: Liquidity, premium/discount, key levels

**Files:** Create `liquidity.ts`, `levels.ts`; Test `tests/analysis-liquidity.test.ts`.

**Interfaces:**
- Consumes: `swingPoints`, `atr`, `periodLevels`/`Period` from `@/lib/indicators/priceAction`.
- Produces: `liquidityFindings(input, settings): Finding[]` (model `'smc'`; kinds `'equalHighs' | 'equalLows' | 'sweep'`), `levelFindings(input, settings): Finding[]` (kinds `'premiumDiscount' | 'pdh' | 'pdl' | 'pwh' | 'pwl' | 'pmh' | 'pml'`).
  - Equal highs/lows: at least two swing points within 0.1 × ATR; level = the higher (highs) or lower (lows) of them.
  - Sweep: a bar whose wick trades beyond that level and whose close is back inside. Direction: sweep of lows is bullish, of highs bearish.
  - Premium/discount: range = last confirmed swing high and low; equilibrium = midpoint; the finding says whether the last close is in premium or discount. Previous period levels come from `periodLevels(candles, period, forexDay)`.

- [ ] **Step 1: Write failing tests**: `two swing highs within 0.1 ATR make equalHighs at the higher price`; `a wick above the level closing back below is a bearish sweep`; `a close above the level is not a sweep`; `last close below the midpoint is discount`; `previous day high comes from the prior forex day when forexDay is true`; `an input with no swings gives no liquidity or premium/discount findings`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** "Analysis: liquidity, premium/discount, key levels".

### Task 6: Engine, bias and the no-look-ahead guarantee

**Files:** Create `src/lib/analysis/engine.ts`; Test `tests/analysis-engine.test.ts`.

**Interfaces:**
- Consumes: every module above.
- Produces: `analyse(input: AnalysisInput, settings: Settings = DEFAULT_SETTINGS): Analysis`; `MODULES: ReadonlyArray<{ model: FindingModel; run: AnalysisModule }>` (the registry Phases 2 and 3 extend); `MIN_BARS = 30`.
- Behaviour: fewer than `MIN_BARS` bars returns `{ bias: 'neutral', findings: [], notes: ['Not enough bars to analyse (need 30).'] }`; disabled models are skipped; ids are stable (`model:kind:startTime`); findings sorted newest first; modules that throw are caught and reported in `notes` without losing the others. Bias is a tally of structure direction on the working timeframe (weight 2), higher-timeframe structure when `higher` is given (weight 2), and premium/discount (weight 1); `biasWhy` lists each contributor.

- [ ] **Step 1: Write failing tests**: `fewer than 30 bars returns a neutral analysis with a note and no throw`; `analyse of bars 0..n equals analyse of bars 0..n+k with the later bars removed` (property over a recorded 300-bar fixture at several n, comparing ids and levels); `a disabled model produces no findings of that model`; `a module that throws is reported in notes`; `bias lists the findings that set it`; `flat series (all bars identical) returns no findings and no NaN levels`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** `engine.ts`; use `tests/fixtures/analysis.ts` to generate the 300-bar fixture deterministically from a fixed seed *for tests only* (labelled test data, never shown in the app).
- [ ] **Step 4: Run** `npx vitest run tests/analysis-*.test.ts` → all PASS.
- [ ] **Step 5: Commit** "Analysis: engine, bias, no-look-ahead test".

### Task 7: Findings to drawings

**Files:** Create `src/lib/analysis/drawings.ts`; Test `tests/analysis-drawings.test.ts`.

**Interfaces:**
- Consumes: `Finding`, `createDrawing`, `Drawing` from `@/lib/drawings/model`.
- Produces: `findingToDrawings(finding: Finding, endTime: number): Drawing[]`. Zones (`levels.top`/`levels.bottom`) become one `'rect'`; single levels (`broken`, `level`, `high`, `low`) become `'hline'`; every drawing gets a `'text'` label (`finding.kind` upper-cased, direction colour). Zones extend to `endTime` (the newest bar) unless `state === 'invalidated'`, which stops at `finding.endTime`. Drawings are ordinary: editable, lockable, deletable.

- [ ] **Step 1: Write failing tests**: `a demand zone becomes a rect from startTime to the newest bar with top and bottom prices`; `an invalidated zone stops at its endTime`; `a bos becomes an hline at the broken price`; `every drawing passes isDrawing`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** using `createDrawing(type, anchors)`.
- [ ] **Step 4: Run** → PASS (also `npx vitest run tests/drawing-tools.test.ts` still passes).
- [ ] **Step 5: Commit** "Analysis: findings to drawings".

### Task 8: Analyst settings in the workspace store

**Files:** Modify `src/store/workspace.ts`, `src/lib/persistence/sync.ts`; Test `tests/analysis-settings.test.ts`.

**Interfaces:**
- Consumes: `Settings`, `DEFAULT_SETTINGS`.
- Produces: persisted field `analyst: Settings`; action `setAnalyst(patch: Partial<Settings>): void`; `sanitizeAnalyst(value: unknown): Settings` (unknown models ignored, `swingStrength` clamped to 1–10, booleans coerced); `RightTab` gains `'analyst'` and `RIGHT_TABS` includes it.

- [ ] **Step 1: Write failing tests**: `sanitizeAnalyst clamps swingStrength to 1..10 and drops unknown models`; `defaultPersisted includes analyst defaults`; `analyst survives a persist and restore round trip`; `analyst is in PERSISTED_KEYS and the sync preference keys`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** following the CLAUDE.md persisted-field checklist (default, sanitiser, `PERSISTED_KEYS`, sync keys).
- [ ] **Step 4: Run** `npx vitest run tests/analysis-settings.test.ts tests/workspace.test.ts` → PASS.
- [ ] **Step 5: Commit** "Workspace: analyst settings".

### Task 9: Analyst panel

Follow the ui-consistency flow for this task: run `ui-consistency:finding-patterns` (panels in `components/alerts`, `components/news`, `components/terminal/CalendarPanel.tsx`) before writing any UI, then `implementing` and `verifying`.

**Files:** Create `src/components/analyst/AnalystPanel.tsx`, `FindingRow.tsx`, `useAnalysis.ts`; Modify `src/components/terminal/RightSidebar.tsx` (tab entry), an icon in `src/components/icons/` (our own, generic); Test `tests/analysis-panel.test.ts` (hook logic) and an e2e step.

**Interfaces:**
- Consumes: `analyse`, `Analysis`, `findingToDrawings`, `closedCount` (`@/lib/replay/session`), `useRuntime` pane `controller.bars` (raw source bars), `useWorkspace` (`analyst`, `commitDrawings`, `drawings`, `chart.symbol`, `chart.timeframe`).
- Produces: `closedBars(bars: readonly Candle[], tfSeconds: number, now: number): Candle[]` (pure, uses `closedCount`; in replay, `now` is the replay clock so only shown bars are analysed); `useAnalysis(paneIndex: number): { status: 'idle'|'analysing'|'ready'|'empty'|'error'|'nodata'; analysis: Analysis | null; run(): void }` — runs on mount, on bar close and on the Analyse button; never on ticks.

Panel contents: header with Analyse button and settings (models, swing strength, auto-run); bias line with its `biasWhy`; findings grouped bullish/bearish/neutral, each row showing kind, reason, state, confidence with its rule, a hover highlight of its bars, and "Draw on chart"; a "Draw all" for the visible list; footer "Rule-based detection, not advice."; a note when the chart type is not time-based ("Analysing source bars, not Renko/Kagi bricks"); states for no data, too few bars, analysing, nothing found, replay, error.

- [ ] **Step 1: Write failing tests**: `closedBars drops the forming newest bar`; `closedBars in replay never returns a bar after the replay clock`; `useAnalysis does not re-run when only the forming bar's close changes`; `a source with 10 bars reports the too-few-bars state`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** the hook and pure helper, then the components using existing `ui/` primitives and `data-tip` tooltips.
- [ ] **Step 4: Run** tests → PASS; `npm run typecheck`.
- [ ] **Step 5: e2e** — in `tests/e2e/features.mjs` add: open the Analyst tab, press Analyse, assert the footer text and at least a state message, draw one finding, assert it is in the object tree, delete it. Run `npm run build && npm run test:e2e`; screenshot checked by eye on desktop and a phone width.
- [ ] **Step 6: Commit** "Analyst panel".

### Task 10: Optional Claude explanation

**Files:** Create `src/lib/analysis/explain.ts`, `src/app/api/analyst/explain/route.ts`, `supabase/migrations/0007_analyst_limits.sql`; Modify `src/lib/entitlements.ts`, `package.json` (add `@anthropic-ai/sdk`), `.env.example`; Test `tests/analysis-explain.test.ts`.

**Interfaces:**
- Consumes: `Finding`, `alertSender()` from `@/lib/market/server/alertAccess` (signed-in or site identity), `LimiterTable`, `limitClient`, `errorResponse` from `@/lib/market/server/api`.
- Produces: `parseExplainRequest(body: unknown): { symbol: string; timeframe: string; bias: Direction; findings: Finding[] }` (throws `MarketError('bad_request', …)`: more than 40 findings, non-finite numbers, strings over 500 chars, unknown model/direction); `buildPrompt(req): { system: string; user: string }`; `GET /api/analyst/explain` returns `{ enabled: boolean }`; `POST` returns `{ text: string }`. `LimitKey` gains `'ai_explanations_per_day'` (default 20; the migration inserts the same value into `plan_limits` for the existing plans — check `0001`/`0002` for the insert pattern).
- System prompt rules: explain only the supplied findings and levels; add no new levels, prices or predictions; say when evidence is weak; no advice. Model id and max tokens come from `ANALYST_MODEL` and `ANALYST_MAX_TOKENS` (server env). The reply is rendered as plain text in the panel; "Explain" shows only when `GET` says enabled.

- [ ] **Step 1: Write failing tests**: `parseExplainRequest rejects 41 findings`; `rejects NaN and Infinity levels`; `truncates or rejects strings over 500 chars`; `buildPrompt contains every finding level and the instruction not to add levels`; `GET reports enabled false when ANALYST key is unset`; `POST without a key returns a clear unavailable error and never calls the network`; `the route source contains no NEXT_PUBLIC key use` (grep-style assertion on the file text); `the 21st request in a day for one sender is rate limited` (stub the client).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**; call the SDK only inside the route, behind `server-only`; stub the SDK in tests (`tests/stubs`). Do not log findings or keys.
- [ ] **Step 4: Run** → PASS; `npm run typecheck`.
- [ ] **Step 5: Wire the panel**: an "Explain" button (visible only when enabled) shows the returned text under the bias with the label "Written by an AI model from the findings above; check it against the chart."; loading, error and rate-limited states. Re-run the Task 9 e2e.
- [ ] **Step 6: Commit** "Analyst: optional Claude explanation".

### Task 11: Verify and hand over

**Files:** Modify `HANDOFF.md`, `PROJECT_STATUS.md`, `TODO.md` (create if absent per CLAUDE.md), `docs/architecture.md`.

- [ ] **Step 1:** Run `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e`; record exact counts.
- [ ] **Step 2:** Update the documents: what was built, files, what was and was not tested (no live broker, no real model call unless a key was provided, no real phone), failed approaches, the exact next action (write the Phase 2 plan), and add an "Analyst" section to `docs/architecture.md`.
- [ ] **Step 3:** Commit and push to `main` per CLAUDE.md: `git -C . -c push.negotiate=true push origin main`.

---

## Self-Review

- **Spec coverage:** engine (Tasks 1–6), evidence and confidence (Task 1 type, each module), replay and closed bars (Tasks 6, 9), panel and Draw on chart (Tasks 7, 9), optional model layer with key, rate limit and prompt rule (Task 10), persistence and limit key (Tasks 8, 10), testing including no-look-ahead (Tasks 6, 9, 11), honest labelling (Tasks 9, 10). Phase 2 and 3 are out of this plan by design (see Scope).
- **Types:** `Finding`, `Settings`, `AnalysisInput`, `AnalysisModule`, `analyse`, `MODULES`, `closedBars`, `findingToDrawings`, `parseExplainRequest` are named once in their producing task and used under the same names later.
- **Gaps accepted:** exact thresholds are pinned per rule above; the Claude model id is configurable by env, so it is not fixed here.
