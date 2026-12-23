# AI Chart Analyst, Phase 2: Chart Patterns Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Chart analyst also finds classic chart patterns (double/triple tops and bottoms, head and shoulders, triangles, wedges, channels, ranges, flags) on closed bars, lists them with evidence, and draws their lines only on request.

**Architecture:** Three new rule sets in `src/lib/analysis/patterns/` (reversals, consolidations, flags) share a small geometry helper and are registered as `model: 'pattern'` entries in `MODULES`. A finding gains an optional `lines` list (time/price anchors); `findingToDrawings` turns it into ordinary labelled trend lines. Everything keeps the Phase 1 rules: closed bars only, swing points confirmed `strength` bars late, no look-ahead, every number carried as evidence.

**Tech Stack:** TypeScript, Vitest, the Phase 1 engine (`src/lib/analysis`), React panel (`src/components/analyst`).

**Spec:** `docs/superpowers/specs/2026-12-21-ai-chart-analyst-design.md` (Phase 2 line: "chart patterns (triangles, wedges, flags, head and shoulders, double tops and bottoms, channels, ranges)"). Phase 1 plan: `docs/superpowers/plans/2026-12-21-ai-chart-analyst-phase-1.md`.

## Global Constraints

- Closed bars only; the forming bar is never analysed (the caller already cuts, `run.ts`). A pattern may only use swings returned by `swingPoints(candles, settings.swingStrength)` (each is known `strength` bars after it forms).
- No look-ahead: for every prefix of a series, a pattern's `startTime`, `evidence`, `lines` and `levels` found on the prefix must equal those found on the full series whenever the pattern was already confirmable at the prefix end (Task 5 test).
- Honest labelling: patterns are "rule-based detection, not advice". No price targets, no projections, no "will break out" wording. A pattern is described as it stands: forming (unbroken) or broken out.
- `Finding.state` for patterns: `fresh` = formed, boundary not yet closed through; `mitigated` = a bar has closed through the boundary (breakout, called "confirmed" in the reason text); `invalidated` = the pattern failed before a breakout (rules below). `tested` is not used by patterns.
- Real data only: tests use hand-built series from `tests/fixtures/analysis.ts` (TEST DATA ONLY, never imported by app code).
- ATR means `atr(candles, 14)` from `swings.ts`; skip any candidate whose ATR is NaN or not positive. Zero-range and flat series must produce no NaN and no findings.
- Only the newest `LOOKBACK` (1000) bars are scanned (`zones.ts`).
- Finding ids are `pattern:<kind>:<startTime>`. Rule text, numbers and levels go through the engine's existing `tidyNumbers`.
- Tooltips use `data-tip`; no new UI controls are needed beyond removing "not built yet" for chart patterns.
- Commit footer on every commit: `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01E4EBTyMxakKyFutbfdxqXb`.

## Review Focus

1. Fewer than 30 bars, or fewer swings than a pattern needs (0, 1, 2 swings): empty result, no throw. Pinned in Tasks 2, 3, 4.
2. Flat series and zero-range bars: no NaN lines, no divide by zero in line fits (two points at the same time, vertical slope), no findings. Pinned in Tasks 1, 3.
3. Overlapping candidates: one run of price must not produce a stack of near-identical patterns from sliding windows. Pinned in Task 3.
4. A pattern whose boundary is closed through only by the still-forming bar must not be reported as broken (closed bars only). Pinned in Task 5.
5. A finding's `lines` never reach the model route: the explain request parser keeps only its known fields. Pinned in Task 5.

---

### Task 1: Pattern lines, geometry and drawing

**Files:**
- Modify: `src/lib/analysis/types.ts` (add optional `lines` to `Finding`)
- Create: `src/lib/analysis/patterns/geometry.ts`
- Modify: `src/lib/analysis/drawings.ts` (labels, lines branch)
- Test: `tests/analysis-pattern-geometry.test.ts`

**Interfaces:**
- Produces `types.ts`: `export interface PatternLine { from: { time: number; price: number }; to: { time: number; price: number } }` and `Finding.lines?: PatternLine[]`.
- Produces `geometry.ts`:
  - `export interface Point { time: number; price: number }`
  - `export function fitLine(points: Point[]): PatternLine | null`: least-squares line through the points, `from`/`to` at the first and last point's time; `null` for fewer than 2 points, equal times only, or any non-finite value.
  - `export function priceAt(line: PatternLine, time: number): number`: the line's price at `time` (NaN for a zero-length line).
  - `export function slopePerBar(line: PatternLine, barSeconds: number): number`: price change per bar.
  - `export function firstCloseBeyond(candles: Candle[], from: number, side: 'above' | 'below', priceOf: (time: number) => number): number`: index of the first bar at or after `from` whose close is above (below) `priceOf(bar.time)`, or -1.
- Produces `drawings.ts`: labels for the new kinds (below) and, for a finding with `lines`, one `trend` drawing per line (first one labelled, the rest unlabelled), in the direction colour; the `lines` branch runs before the `top/bottom` branch.
- New kinds and labels: `doubleTop` 'Double top', `doubleBottom` 'Double bottom', `tripleTop` 'Triple top', `tripleBottom` 'Triple bottom', `headShoulders` 'H&S', `inverseHeadShoulders` 'Inv H&S', `ascendingTriangle` 'Asc triangle', `descendingTriangle` 'Desc triangle', `symmetricalTriangle` 'Sym triangle', `risingWedge` 'Rising wedge', `fallingWedge` 'Falling wedge', `channelUp` 'Channel up', `channelDown` 'Channel down', `range` 'Range', `bullFlag` 'Bull flag', `bearFlag` 'Bear flag'.

- [ ] **Step 1: Write the failing tests** in `tests/analysis-pattern-geometry.test.ts`:
  - `fitLine through (0,10),(10,20),(20,30) has slope 1 per second and priceAt(15) is 25`.
  - `fitLine returns null for one point, for two points at the same time, and for a NaN price`.
  - `slopePerBar multiplies the per-second slope by the bar length`.
  - `firstCloseBeyond finds the first close above a rising line and returns -1 when none`.
  - `findingToDrawings turns a finding with two lines into two trend drawings, labelled once` (build a `Finding` literal with `lines`; assert `type === 'trend'`, `drawings[0].text === 'Double top'`, `drawings[1].text` is falsy, and the anchors equal the line ends).
  - `findingLabel names every new kind` (loop over the table above).
- [ ] **Step 2: Run, expect FAIL** (`npx vitest run tests/analysis-pattern-geometry.test.ts`): module `patterns/geometry` not found.
- [ ] **Step 3: Implement** the types, `geometry.ts` and the drawings changes as specified above. A drawing's `text` is the label.
- [ ] **Step 4: Run** the same command; Expected: PASS. Run `npm run typecheck`; Expected: exit 0.
- [ ] **Step 5: Commit** `git add src/lib/analysis/types.ts src/lib/analysis/patterns/geometry.ts src/lib/analysis/drawings.ts tests/analysis-pattern-geometry.test.ts` with message "Analysis: pattern lines, geometry and drawing".

### Task 2: Reversal patterns (double/triple tops and bottoms, head and shoulders)

**Files:**
- Create: `src/lib/analysis/patterns/reversals.ts`
- Test: `tests/analysis-patterns-reversals.test.ts`

**Interfaces:**
- Consumes `swingPoints`, `atr`, `LOOKBACK`, `fitLine`, `priceAt`, `firstCloseBeyond`, `Finding`, `AnalysisInput`, `Settings`.
- Produces `export function reversalFindings(input: AnalysisInput, settings: Settings): Finding[]` (`model: 'pattern'`, newest first like the other modules).

Rules (tops; bottoms are the mirror image, direction flipped):
- **Double top** (`doubleTop`, bearish): two consecutive swing highs `a`, `b` with `|a−b| ≤ 0.5 × ATR(b)`, between 5 and 80 bars apart, and a lowest low `v` between them with `min(a,b) − v ≥ 1.5 × ATR(b)`. Neckline = `v` (levels `{ neckline: v, top: max(a,b) }`). Lines: one flat neckline from `a.time` to the end time.
- **Triple top** (`tripleTop`): three consecutive swing highs all within `0.5 × ATR` of each other, each valley between them ≥ `1.5 × ATR` deep; neckline = the lower valley. Pairs inside a triple are not also reported as doubles.
- **Head and shoulders** (`headShoulders`, bearish): three consecutive swing highs `L, H, R` with `H − max(L,R) ≥ 0.5 × ATR(H)`, `|L−R| ≤ 1 × ATR(H)`, at most 120 bars from `L` to `R`; the troughs `t1` (lowest low between `L` and `H`) and `t2` (between `H` and `R`) define the neckline (`fitLine`); `H − priceAt(neckline, H.time) ≥ 1.5 × ATR(H)`. Levels `{ neckline: priceAt(neckline, R.time), head: H }`. Lines: the neckline from `t1` to the end time. Inverse is the mirror (`inverseHeadShoulders`, bullish).
- **State:** after the last swing, the first bar that closes through the neckline (below for tops, above for bottoms) makes the pattern `mitigated` (end time = that bar; reason says "confirmed"). If instead a bar closes beyond the pattern extreme first (above the top/head by more than `0.5 × ATR`), it is `invalidated`. Otherwise `fresh`, end time = newest bar.
- **Confidence:** `high` when confirmed; `medium` when unbroken and the symmetry measure (`|a−b|` for doubles, `|L−R|` for H&S) is under half its limit; else `low`; `confidenceWhy` names which.
- Evidence: the swing times, the valley/trough times and the breakout bar time when present. Reason text states the numbers (the two highs, the neckline).

- [ ] **Step 1: Write the failing tests** (series built with `series`/`fromHighs`; the fixtures pad with flat-ish bars so ATR(14) exists; use ≥ 40 bars):
  - `finds a double top with its neckline, unbroken => fresh, bearish, high levels equal, evidence has both highs and the valley`.
  - `a close below the neckline makes it mitigated with the breakout bar as end time and confidence high`.
  - `a close above the top by more than half an ATR before any breakout makes it invalidated`.
  - `a double bottom is the bullish mirror`.
  - `three equal highs give one tripleTop and no doubleTop for the same pairs`.
  - `finds a head and shoulders and an inverse head and shoulders, neckline line has two anchors`.
  - `highs further apart than 0.5 ATR, valleys shallower than 1.5 ATR, or a shoulder higher than the head give nothing` (three separate series).
  - `0, 1 and 2 swings and fewer than 30 bars return an empty list without throwing`.
  - `a flat series returns an empty list with no NaN anywhere` (also `JSON.stringify` of the result has no `null` levels).
  - `findings are newest first and ids are pattern:<kind>:<startTime>`.
- [ ] **Step 2: Run, expect FAIL** (module not found).
- [ ] **Step 3: Implement `reversalFindings`** per the rules; work on the swing lists once, compute ATR once.
- [ ] **Step 4: Run** `npx vitest run tests/analysis-patterns-reversals.test.ts`; Expected: PASS. Then **mutation check:** change `>= 1.5` (valley depth) to `>= 0.1`, confirm the "shallower valleys give nothing" test FAILS, revert with `git checkout -- src/lib/analysis/patterns/reversals.ts` only if nothing else is uncommitted there (otherwise undo by hand), re-run to PASS.
- [ ] **Step 5: Commit** `git add src/lib/analysis/patterns/reversals.ts tests/analysis-patterns-reversals.test.ts`, "Analysis: reversal patterns".

### Task 3: Triangles, wedges, channels and ranges

**Files:**
- Create: `src/lib/analysis/patterns/consolidations.ts`
- Test: `tests/analysis-patterns-consolidations.test.ts`

**Interfaces:**
- Consumes the same helpers as Task 2.
- Produces `export function consolidationFindings(input: AnalysisInput, settings: Settings): Finding[]`.

Rules:
- A candidate is the last 3 confirmed swing highs and last 3 swing lows ending at a chosen swing (fall back to 2 and 2), spanning at least 15 bars and at most 150, with highs and lows interleaved in time. Fit `upper` through the highs and `lower` through the lows with `fitLine`; every swing must be within `0.35 × ATR` of its line; the upper line must stay above the lower line across the span.
- Slopes are in ATR per bar: `s = slopePerBar(line, tf) / ATR(end)`. Flat means `|s| < 0.03`. Converging means the gap at the end is under `0.8 ×` the gap at the start; parallel means the slopes differ by under `0.02`.
- Classification (kind, direction before a breakout):
  - both flat, gap ≥ 2 ATR: `range`, neutral.
  - upper flat, lower rising, converging: `ascendingTriangle`, bullish. Lower flat, upper falling, converging: `descendingTriangle`, bearish. Upper falling and lower rising: `symmetricalTriangle`, neutral.
  - both rising and converging: `risingWedge`, bearish. Both falling and converging: `fallingWedge`, bullish.
  - parallel and not flat: `channelUp` (bullish) or `channelDown` (bearish), gap ≥ 2 ATR.
- State: the first bar after the last swing whose close is beyond a boundary line (above upper, below lower) makes it `mitigated`, end time = that bar, and the finding's direction becomes the breakout direction (reason says "closed above/below the … line"). A pattern with no break and whose last touch is more than 40 bars before the newest bar is dropped as stale. Otherwise `fresh`, end time = newest bar.
- Levels: `{ upper: priceAt(upper, end), lower: priceAt(lower, end) }`. Lines: `[upper, lower]`. Confidence: `high` when each line has 3 touches and the pattern is broken; `medium` with 3 touches on one line; else `low`.
- **No stacking:** scan candidate end swings from newest to oldest; accept a candidate only if it ends before the start of the previously accepted one.

- [ ] **Step 1: Write the failing tests** (hand-built zig-zag series, ATR about 1–2 so the thresholds are exercised):
  - one test per kind: `ascendingTriangle`, `descendingTriangle`, `symmetricalTriangle`, `risingWedge`, `fallingWedge`, `channelUp`, `channelDown`, `range`, each asserting kind, direction, state `fresh`, two lines, and `upper > lower` levels.
  - `a close above the upper line of a range makes it mitigated with direction bullish and end time at that bar`.
  - `a stale unbroken pattern (last touch 60 bars before the end) is dropped`.
  - `swings more than 0.35 ATR from the fitted line give nothing`.
  - `one long zig-zag produces non-overlapping findings (each ends before the next starts)`.
  - `0, 1, 2 swings and fewer than 30 bars give an empty list`; `flat series gives an empty list, no NaN` (a vertical or zero-length fit must not throw).
  - `a range narrower than 2 ATR gives nothing`.
- [ ] **Step 2: Run, expect FAIL** (module not found).
- [ ] **Step 3: Implement `consolidationFindings`** per the rules.
- [ ] **Step 4: Run** `npx vitest run tests/analysis-patterns-consolidations.test.ts`; Expected: PASS. **Mutation check:** change the `0.35` touch tolerance to `5`, confirm "swings far from the line give nothing" FAILS, undo, re-run PASS.
- [ ] **Step 5: Commit** `git add src/lib/analysis/patterns/consolidations.ts tests/analysis-patterns-consolidations.test.ts`, "Analysis: triangles, wedges, channels, ranges".

### Task 4: Flags

**Files:**
- Create: `src/lib/analysis/patterns/flags.ts`
- Test: `tests/analysis-patterns-flags.test.ts`

**Interfaces:**
- Produces `export function flagFindings(input: AnalysisInput, settings: Settings): Finding[]`.

Rules (bull flag; bear flag is the mirror):
- **Pole:** a swing low followed by a swing high at most 12 bars later with `high − low ≥ 3 × ATR(high)`.
- **Flag:** the 5 to 20 bars after the pole high, with `max high − min low ≤ 0.5 × pole height`, the lowest low at most 50% of the pole below the pole high, and the flag's high not above the pole high by more than `0.25 × ATR`.
- Levels `{ high: flag high, low: flag low, poleStart, poleEnd }`. Lines: the pole (pole low to pole high), the flag top and the flag bottom (flat lines from the pole high time to the end time).
- State: the first close above the flag high after the flag makes it `mitigated`; a close below the pole low plus 50% of the pole before that makes it `invalidated`; otherwise `fresh`. Direction bullish (bear flag bearish).
- Confidence: `high` when confirmed and the flag retraced under 38%; `medium` when unbroken and under 38%; else `low`.
- Pennants are not built in this phase (a flag is the only tight-consolidation shape).

- [ ] **Step 1: Write the failing tests:** `finds a bull flag after a 4 ATR pole, fresh, lines are pole + top + bottom`; `a close above the flag high makes it mitigated`; `a retrace past 50% invalidates it`; `a bear flag is the mirror`; `a pole smaller than 3 ATR gives nothing`; `a flag longer than 20 bars gives nothing`; `0, 1, 2 swings, under 30 bars and a flat series give an empty list, no NaN`.
- [ ] **Step 2: Run, expect FAIL** (module not found).
- [ ] **Step 3: Implement `flagFindings`.**
- [ ] **Step 4: Run** `npx vitest run tests/analysis-patterns-flags.test.ts`; Expected: PASS. **Mutation check:** change the `3 ×` pole threshold to `0.1 ×`, confirm "pole smaller than 3 ATR" FAILS, undo, re-run PASS.
- [ ] **Step 5: Commit** `git add src/lib/analysis/patterns/flags.ts tests/analysis-patterns-flags.test.ts`, "Analysis: flags".

### Task 5: Engine, bias, panel and the no-look-ahead guarantee

**Files:**
- Modify: `src/lib/analysis/engine.ts` (register three modules, bias line)
- Modify: `src/components/analyst/AnalystPanel.tsx` (remove `pattern` from `PARTIAL`)
- Test: `tests/analysis-patterns-engine.test.ts`

**Interfaces:**
- Consumes `reversalFindings`, `consolidationFindings`, `flagFindings`.
- Produces `MODULES` entries `{ name: 'reversal patterns' | 'triangles, wedges and channels' | 'flags', model: 'pattern', run }`, each honouring `settings.models.pattern`. The bias tally adds `±1` for the newest confirmed (`mitigated`) pattern, text "Chart pattern: a confirmed <label> points <direction>"; unbroken patterns add nothing.

- [ ] **Step 1: Write the failing tests** in `tests/analysis-patterns-engine.test.ts`:
  - `analyse runs the pattern modules and returns pattern findings on a built double top series`.
  - `turning the pattern model off removes every pattern finding and keeps the other models`.
  - `a confirmed pattern adds one line to biasWhy; an unbroken one adds none`.
  - `a breakout made only by the still-forming bar is not reported as broken`: build a double top, truncate the bars before the breakout bar to get `closed`, assert `fresh`; with the breakout bar closed assert `mitigated`.
  - `no look-ahead`: for every prefix `n` of a built 300-bar series containing a double top, a head and shoulders and a range, patterns found on the prefix whose `evidence` times are all at least `swingStrength × barSeconds` before the prefix end and whose state is `fresh` appear unchanged (same `startTime`, `evidence`, `lines`, `levels`) in the result for the full series, or have since become `mitigated`/`invalidated`; assert `compared > 20`.
  - `the explain request parser drops lines`: `parseExplainRequest` of a body whose finding carries `lines` returns findings without a `lines` property.
  - `every pattern finding has finite levels, lines and times` over a seeded random walk (`randomWalk(600, 3)`).
- [ ] **Step 2: Run, expect FAIL** (no pattern findings from `analyse`).
- [ ] **Step 3: Implement** the registrations and the bias line; remove `'pattern'` from `PARTIAL` in the panel and change its label to 'Chart patterns'.
- [ ] **Step 4: Run** `npx vitest run tests/analysis-patterns-engine.test.ts tests/analysis-engine.test.ts tests/analysis-panel.test.ts`; Expected: PASS. **Mutation check:** make the breakout test peek at the newest (forming) bar instead of closed bars, confirm the "forming bar" test FAILS, undo, re-run PASS. Run `npm run typecheck`; Expected: exit 0.
- [ ] **Step 5: Commit** `git add src/lib/analysis/engine.ts src/components/analyst/AnalystPanel.tsx tests/analysis-patterns-engine.test.ts`, "Analysis: register chart patterns, bias and no-look-ahead test".

### Task 6: Verify, document, review

**Files:**
- Modify: `HANDOFF.md`, `PROJECT_STATUS.md`, `TODO.md`, `docs/architecture.md`
- Modify: `tests/e2e/features.mjs` only if the existing analyst step needs the new tab text (it should not)

- [ ] **Step 1:** `npm run typecheck` (exit 0), `npm test` (all pass; record the count), `npm run build` (ok), `npm run test:e2e` (all steps pass; record the count). Expected: every command succeeds. The e2e fixture data may or may not contain a pattern: do not assert one.
- [ ] **Step 2:** Look at the panel in a screenshot of a chart where a pattern finding exists if the fixture has one; otherwise state in `HANDOFF.md` that pattern drawing was tested by unit tests only.
- [ ] **Step 3:** Update the four documents: what was added, the tested and not-tested lists, the decisions below, the exact next action (Phase 3: ICT models and BTMM), and the deferred items.
- [ ] **Step 4: Commit** `git add HANDOFF.md PROJECT_STATUS.md TODO.md docs/architecture.md`, "Docs: Chart Analyst phase 2".

## Decisions recorded in this plan

- Cup and handle, pennants and measured-move targets are not built in Phase 2 (they are not in the spec's list, or are predictions); they go to `TODO.md`.
- Pattern states reuse the existing `FindingState` values with the meaning above, rather than adding new values (no change to persisted settings, the explain route's parser or the panel).
- Patterns draw as ordinary trend lines, never a new drawing type.
