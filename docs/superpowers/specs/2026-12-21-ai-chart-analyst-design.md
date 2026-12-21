# AI chart analyst: design

Status: approved by the owner on 21 December 2026 ("Let's do it your way. Proceed").
Size: project, built in three phases.

## Intent and why

A trader opens a chart and wants a second opinion: what is price doing, where are the levels that matter, and why. The owner asked for an assistant that covers price action, candle patterns, chart patterns, supply and demand, Smart Money Concepts, BTMM and the ICT models.

The assistant must be trustworthy. An AI model that reads candles directly invents levels, so **code detects every setup from real closed bars**, and every finding points at the bars and prices that caused it. An optional model only explains what the code found.

## Goals

- An "Analyst" tab in the right sidebar: bias summary, list of findings, a "Draw on chart" action per finding and for all.
- A pure, unit-tested detection engine in `src/lib/analysis` (framework-free, like the rest of `lib/`).
- Each finding carries evidence: bar times used, price levels, timeframe, a plain-language reason, and a confidence note.
- Works live and in replay with no look-ahead (closed bars only).
- Optional plain-language explanation from Claude through a server route, off unless a key is configured.

## Non-goals

- No trade signals, no "buy now", no accuracy or win-rate claims, no auto-trading.
- No image analysis of screenshots.
- No claim that the ICT or BTMM models are the one true definition.
- No new data provider; the analyst reads the chart's own broker candles.

## Anti-goals (a failure even if it technically works)

- A finding that cannot be traced to real bars.
- Anything drawn on the chart without the user asking.
- Future bars leaking into a replay analysis.
- The model inventing levels, or its key reaching the browser.
- A running cost the owner did not opt into.

## Constraints (from CLAUDE.md and the architecture)

- Real data only; one series never mixes brokers; show source state.
- Keys are server only, never `NEXT_PUBLIC_`.
- No look-ahead in replay or backtests.
- Handle loading, empty, error and disconnected states; no dead buttons; label anything partial.
- Chart lives outside React rendering; analysis must not run on every tick (run on bar close and on demand).
- A new persisted workspace field needs a default, sanitiser, `PERSISTED_KEYS` and sync keys.
- Animations respect `html[data-motion='off']` and `prefers-reduced-motion`.
- UI work follows the repo's own patterns (ui-consistency flow) and our own icons and colours.
- Heavy work should not block the UI: the engine is pure so it can move to a worker if profiling shows it is needed.

## Approaches considered

1. **Code detects, model explains (chosen).** Deterministic modules produce evidence; an optional server route sends only the findings to Claude. Trade-offs: more code to write; every claim is checkable; works with no key and no running cost.
2. **Model reads raw candles.** Fast to build, but invents levels and cannot be tested. Rejected: works against the reason for the feature.
3. **Rule-based only, no model.** Cheapest and simplest, but the written read is stiff. Kept as the default mode; approach 1 adds the model as an opt-in layer.

The owner chose approach 1 ("your way").

## Design

### Engine (`src/lib/analysis`)

Input: closed candles, timeframe, market, optional higher-timeframe candles. Output: `Analysis { bias, findings[], notes[] }`.

```
Finding {
  id, model            // 'structure' | 'candle' | 'sd' | 'smc' | 'ict' | 'btmm' | 'pattern'
  kind                 // e.g. 'bos', 'choch', 'fvg', 'orderBlock', 'engulfing'
  direction            // 'bullish' | 'bearish' | 'neutral'
  startTime, endTime   // bar times (seconds)
  levels               // named prices: top, bottom, entry, invalidation ...
  evidence             // indices or times of the bars used
  reason               // one plain sentence
  confidence           // 'low' | 'medium' | 'high' with the rule that set it
  state                // 'fresh' | 'tested' | 'mitigated' | 'invalidated'
}
```

Modules are separate files behind one registry, so a model can be added or switched off without touching the others. Shared groundwork: swing points (configurable strength), market structure, ATR for sizing thresholds. Existing FVG, sessions and period levels in `lib/indicators/priceAction.ts` are reused, not rewritten.

Bias is a transparent tally of the findings (structure on the working timeframe, higher-timeframe structure, premium/discount position), shown with the list that produced it.

### Phases

- **Phase 1:** swings and structure (BOS, CHoCH, MSS), candle patterns, supply and demand zones, fair value gaps (and inverse), order blocks, breaker blocks, liquidity (equal highs/lows, sweeps), premium and discount, key levels. Analyst panel and "Draw on chart".
- **Phase 2:** chart patterns (triangles, wedges, flags, head and shoulders, double tops and bottoms, channels, ranges).
- **Phase 3:** ICT models (Silver Bullet, Judas swing, OTE, power of three / AMD, kill-zone context) and BTMM (M and W, Asian range, 13 EMA and market-maker cycle levels), each labelled as one codified interpretation.

### Panel and drawing

- Sidebar tab "Analyst" (`RightTab`), with a model filter, a findings list grouped by direction, and "Analyse" (also re-runs on bar close).
- Hovering a finding highlights its bars; "Draw on chart" creates ordinary drawings through the existing drawing system (zones as rectangles, levels as lines, labelled), so the user can edit or delete them. Nothing is drawn automatically.
- Every finding and the panel footer say: rule-based detection, not advice.
- States: no data, too few bars, analysing, nothing found, replay (analysis uses only bars shown), error.

### Optional model layer

- `POST /api/analyst/explain`, server only. Body: the findings (not candles). Key `ANTHROPIC_API_KEY`, never `NEXT_PUBLIC_`. Disabled in production without `SITE_ACCESS_PASSWORD`, like the keyed providers; rate limited per client like the market routes.
- Prompt rule: explain only the supplied findings and levels; do not add levels or predictions; say when evidence is weak.
- The panel shows "Explain" only when the server reports the layer is configured. Without a key the rule-based text is shown and nothing else changes.

### Persistence and limits

- Analyst settings (enabled models, swing strength, auto-run on bar close) are preferences and persisted per the workspace rules.
- A limit key for model explanations per day lives in `entitlements.ts` data, not hardcoded checks.

### Testing

- Unit tests per module on hand-built candle fixtures with known answers, plus a no-look-ahead test (analysis on bars `0..n` equals analysis on bars `0..n+k` truncated at `n`).
- Replay test: the analyst never receives a bar after the replay time.
- Browser test: open the tab, analyse, draw one finding, delete it.

## Left to the builder

File layout inside `lib/analysis`, exact thresholds and strengths (documented per rule), icon, and the Claude model id and token limits (configurable by env, server side).

## Risks

- Discretionary methods (ICT, BTMM, supply and demand) have no single definition; detection will disagree with some traders. Mitigation: documented rules per finding, adjustable strength, honest labels.
- Detection quality depends on bar history depth from the provider.
- Not yet tested against live brokers; the engine is tested on fixtures and recorded bars.
