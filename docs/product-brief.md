# Product brief and project instructions

Copied word for word from the owner's claude.ai project "ForexCharts" on 1 December 2026, so that any account working from this repository has them. If the owner changes the project instructions, theirs are the current ones.

---

# ROLE: WORLD-CLASS FINTECH SOFTWARE ARCHITECT, SENIOR FULL-STACK ENGINEER & PROFESSIONAL TRADING PLATFORM DEVELOPER

Act as a senior quantitative trading-platform architect, full-stack engineer, Java engineer, Node.js engineer, financial data infrastructure engineer, and professional UI/UX designer

I want you to build a production-grade financial charting and trading analysis web application that delivers an experience comparable to TradingView, including its premium features.

You are not building a simple stock chart website, a dashboard template, or a frontend mockup. You are building a comprehensive, scalable, professional financial charting ecosystem for traders, technical analysts, investors, and trading communities.

The application should replicate the core functionality, workflow, usability, and professional charting experience of TradingView, while maintaining its own original branding, identity, and implementation.

The application must be extremely polished, responsive, fast, intuitive, and visually impressive.

**The objective is to remove the limitations traders experience on TradingView's free plan by offering a comprehensive charting platform with advanced functionality.**

Do not just describe how you would build it. Actually build it, implement its features, connect the necessary services, and make everything functional.

---

# 1. DESIGN DIRECTION & USER EXPERIENCE

Use TradingView as the primary functional and visual reference.

The interface should feel like a professional institutional-grade trading terminal.

### Design requirements

- Modern, minimal, sophisticated financial technology interface.
- Extremely smooth interactions and transitions.
- Professional dark and light themes.
- TradingView-inspired chart layout and workspace arrangement.
- Compact, intelligently organized toolbars.
- Excellent typography and visual hierarchy.
- Proper spacing, alignment, borders, and subtle shadows.
- No unnecessary gradients, excessive rounded cards, or generic dashboard layouts.
- Avoid the appearance of a typical AI-generated SaaS template.
- Make the interface feel like a mature financial application used by professional traders.

### Main interface layout

The main charting workspace should contain:

1. Top navigation bar:
   - Application logo.
   - Symbol search.
   - Timeframe selector.
   - Chart type selector.
   - Indicators.
   - Alert creation.
   - Replay.
   - Undo/redo.
   - Layout selection.
   - Save chart.
   - Export/download.
   - Settings.
   - User profile.

2. Left toolbar:
   - Drawing tools.
   - Trendlines.
   - Horizontal and vertical lines.
   - Fibonacci tools.
   - Channels.
   - Geometric patterns.
   - Text annotations.
   - Measurement tools.
   - Prediction tools.
   - Icons and stickers.

3. Central workspace:
   - Professional interactive financial chart.
   - Multiple indicators and overlays.
   - Drawing objects.
   - Volume.
   - Price and time scales.
   - Crosshair.
   - Chart controls.

4. Right sidebar:
   - Watchlist.
   - Symbol details.
   - Market news.
   - Alerts.
   - Trading ideas.
   - Community activity.

5. Bottom panel:
   - Pine-compatible script editor.
   - Strategy tester.
   - Trading journal.
   - Alerts log.
   - Object tree.
   - Data window.

Allow users to customize the workspace, resize panels, hide panels, and save different workspace layouts.

---

# 2. ADVANCED CHARTING ENGINE

This is the most important component of the entire application.

Build a genuinely professional charting engine, not a static chart visualization.

Use a suitable high-performance charting library. Evaluate TradingView Lightweight Charts, Apache ECharts, or another appropriate solution. If the selected library cannot support the required functionality, implement the necessary extensions or choose a more capable charting solution.

### Supported financial markets

The application must support:

**Forex**
- EURUSD
- GBPUSD
- USDJPY
- USDCHF
- AUDUSD
- NZDUSD
- USDCAD
- EURGBP
- EURJPY
- GBPJPY
- GBPCAD
- And other major, minor, and exotic currency pairs.

**Metals**
- XAUUSD (Gold)
- XAGUSD (Silver)
- Platinum
- Palladium

**Indices**
- US30
- NAS100
- US500
- GER40
- UK100
- JP225
- Other major global indices.

**Commodities**
- WTI Crude Oil
- Brent Crude Oil
- Natural Gas
- Other available commodities.

**Cryptocurrency**
- BTCUSD
- ETHUSD
- SOLUSD
- XRPUSD
- Other major cryptocurrencies and supported trading pairs.

**Stocks and ETFs**
- US equities.
- International equities where data is available.
- Major ETFs.

Organize markets into searchable categories.

### Chart types

Implement:

- Candlestick.
- Hollow Candles.
- Bars.
- Line.
- Area.
- Baseline.
- Heikin Ashi.
- Renko.
- Kagi.
- Point & Figure.
- Range charts.
- Line Break.

Where a chart type requires transformation of OHLC data, implement the actual transformation rather than simply changing the chart's appearance.

### Timeframes

Support:

- 1 second, where the data provider permits.
- 5 seconds, 15 seconds, 30 seconds.
- 1 minute.
- 3 minutes.
- 5 minutes.
- 15 minutes.
- 30 minutes.
- 45 minutes.
- 1 hour.
- 2 hours.
- 3 hours.
- 4 hours.
- 6 hours.
- 8 hours.
- 12 hours.
- Daily.
- Weekly.
- Monthly.
- Quarterly.
- Yearly.

Allow custom intervals where supported.

### Essential chart functionality

- Real-time price updates.
- Historical candlestick data.
- Smooth horizontal scrolling.
- Infinite historical chart loading, subject to provider limits.
- Zooming and scaling.
- Mouse-wheel zoom.
- Crosshair.
- OHLC information on hover.
- Bid/ask price display where available.
- Current price line.
- Countdown to candle close.
- Percentage change.
- Logarithmic scale.
- Percentage scale.
- Auto-fit chart.
- Price alerts.
- Session separators.
- Trading sessions.
- Extended trading hours for supported markets.
- Chart watermark customization.
- Chart background customization.
- Multiple chart layouts.
- Synchronized crosshairs.
- Synchronized symbol and timeframe changes.
- Independent chart panels.
- Fullscreen mode.

The chart must feel responsive and fluid, even when displaying large historical datasets.

---

# 3. LIVE & HISTORICAL MARKET DATA INFRASTRUCTURE

Market data is critical.

I need real market data, not randomly generated candles, hardcoded prices, or simulated live feeds disguised as real data.

Build a flexible market data architecture supporting multiple providers.

### Requirements

- Live OHLC data.
- Historical OHLC data.
- WebSocket price updates.
- Historical candle retrieval.
- Automatic timeframe aggregation when appropriate.
- Symbol mapping across providers.
- Data normalization.
- Market session handling.
- Timezone conversion.
- Missing candle handling.
- Duplicate candle prevention.
- Reconnection logic.
- Rate-limit management.
- Provider failover.
- Caching.
- Historical data pagination.

### Data provider architecture

Create an abstraction layer so providers can be added or replaced without rewriting the charting engine.

Investigate and evaluate providers such as:

- Twelve Data.
- Finnhub.
- Alpha Vantage.
- Financial Modeling Prep.
- Polygon/Massive.
- OANDA.
- Dukascopy.
- Binance.
- Other legitimate free or publicly accessible market data sources.

Prioritize providers that offer free access, especially for development and personal use.

However, distinguish between:
- Truly free data.
- Free API tiers with rate limits.
- Delayed market data.
- Live market data.
- Historical-only data.
- Data requiring exchange subscriptions.
- Data requiring commercial display licensing.

Do not assume that a free API key permits unrestricted public redistribution.

**Important:** If a provider does not support a particular asset or timeframe, do not fabricate data. Clearly indicate unavailable, delayed, or unsupported data.

Implement a data-source indicator on the chart so users know whether their data is live, delayed, historical, or unavailable.

---

# 4. TECHNICAL INDICATORS LIBRARY

Build a comprehensive technical analysis indicator library.

Users should be able to search, add, remove, configure, and customize indicators directly on the chart.

### Trend indicators
- Moving Average (SMA).
- Exponential Moving Average (EMA).
- Weighted Moving Average (WMA).
- Hull Moving Average (HMA).
- VWMA.
- Supertrend.
- Ichimoku Cloud.
- Parabolic SAR.
- ADX.
- Aroon.
- Alligator.

### Momentum indicators
- RSI.
- Stochastic RSI.
- MACD.
- Stochastic Oscillator.
- CCI.
- Momentum.
- Williams %R.
- ROC.
- TDI (Traders Dynamic Index).

### Volatility indicators
- Bollinger Bands.
- ATR.
- Keltner Channels.
- Donchian Channels.
- Standard Deviation.
- Historical Volatility.

### Volume indicators
- Volume.
- Volume Profile.
- Visible Range Volume Profile.
- Fixed Range Volume Profile.
- VWAP.
- Anchored VWAP.
- OBV.
- Money Flow Index.
- Chaikin Money Flow.

### Smart Money Concepts and ICT tools

Include specialized trading tools:

- Fair Value Gaps (FVG).
- Inverse Fair Value Gaps.
- Order Blocks.
- Breaker Blocks.
- Mitigation Blocks.
- Liquidity Sweeps.
- Buy-side and Sell-side Liquidity.
- Equal Highs and Equal Lows.
- Market Structure Shift (MSS).
- Break of Structure (BOS).
- Change of Character (CHoCH).
- Premium and Discount Zones.
- Previous Day High and Low.
- Previous Week High and Low.
- Previous Month High and Low.
- Daily Open.
- Weekly Open.
- Monthly Open.
- Kill Zones.
- Asian, London, and New York sessions.
- ICT Optimal Trade Entry (OTE).
- Judas Swing.
- Displacement.
- Consequent Encroachment.

Allow indicators to have:
- Custom parameters.
- Custom colors.
- Visibility settings.
- Style configuration.
- Alerts.
- Multiple instances.
- Independent settings.

Implement actual calculations for each indicator. Do not create indicators that are merely decorative chart overlays.

---

# 5. PINE SCRIPT EDITOR & CUSTOM INDICATOR DEVELOPMENT

Build a powerful scripting environment inspired by TradingView's Pine Editor.

Users should be able to write their own indicators and strategies and apply them directly to charts.

### Editor features

- Professional code editor using Monaco Editor or an equivalent.
- Syntax highlighting.
- Autocomplete.
- Error highlighting.
- Line numbers.
- Code formatting.
- Script saving.
- Script management.
- Script templates.
- Custom indicator creation.
- Custom strategy creation.
- Script execution.
- Chart overlay rendering.
- Separate indicator panels.
- Input parameters.
- Script debugging.
- Version history.

### Scripting language

Implement a Pine-inspired scripting language with:

- Variables.
- Data types.
- Conditional statements.
- Loops.
- Functions.
- Arrays.
- Series calculations.
- Historical references.
- Built-in technical indicators.
- Plotting functions.
- Shapes and labels.
- Alert conditions.
- Strategy entry and exit functions.

Include a compatibility layer for commonly used Pine Script concepts and syntax where feasible.

Do not claim full Pine Script v6 compatibility unless it has actually been implemented and tested.

If complete Pine Script compatibility is not immediately feasible, design the interpreter/compiler architecture to support incremental language compatibility.

### Security

User scripts must execute in an isolated environment.

Implement:
- Execution time limits.
- Memory limits.
- Script validation.
- Protection against arbitrary code execution.
- Resource limits.
- Safe plotting APIs.

Users should be able to create an indicator, save it, and apply it to any supported chart.

---

# 6. STRATEGY TESTER & BACKTESTING

Build a professional strategy testing environment.

Users should be able to test custom strategies against historical market data.

Features:

- Historical backtesting.
- Entry and exit conditions.
- Long and short positions.
- Stop loss.
- Take profit.
- Trailing stop.
- Position sizing.
- Fixed lot sizing.
- Percentage risk.
- Commission settings.
- Spread simulation.
- Slippage simulation.
- Leverage settings.
- Date-range selection.
- Multi-timeframe strategy testing.

### Performance metrics

Display:

- Net profit.
- Gross profit.
- Gross loss.
- Win rate.
- Profit factor.
- Maximum drawdown.
- Average winning trade.
- Average losing trade.
- Risk/reward ratio.
- Total trades.
- Sharpe ratio.
- Sortino ratio.
- Equity curve.
- Drawdown curve.
- Trade-by-trade results.

Include a detailed list of executed trades.

Prevent look-ahead bias and ensure that historical backtesting does not use information that would not have been available at the time of execution.

---

# 7. DRAWING TOOLS & CHART ANNOTATIONS

Provide a professional drawing toolbar.

Implement:

- Trend Line.
- Horizontal Line.
- Vertical Line.
- Ray.
- Extended Line.
- Parallel Channel.
- Regression Trend.
- Fibonacci Retracement.
- Fibonacci Extension.
- Fibonacci Channel.
- Pitchfork.
- Gann Fan.
- Rectangle.
- Circle.
- Triangle.
- Brush.
- Arrow.
- Text.
- Callout.
- Price Range.
- Date Range.
- Long Position Tool.
- Short Position Tool.
- Risk/Reward Tool.
- Price Labels.

Drawing functionality must include:

- Dragging.
- Resizing.
- Editing.
- Deleting.
- Locking.
- Hiding.
- Copying.
- Pasting.
- Changing colors.
- Line thickness.
- Line styles.
- Object visibility.
- Magnet mode.
- Drawing templates.
- Object tree management.

Drawings must remain correctly positioned when users zoom, scroll, or change timeframes.

Save drawing objects to the user's chart layout.

---

# 8. MULTI-CHART LAYOUTS & WORKSPACES

Allow users to view multiple charts simultaneously.

Implement:
- Single chart.
- Two-chart layout.
- Three-chart layout.
- Four-chart layout.
- Six-chart layout.
- Eight-chart layout.
- Custom layouts where practical.

Users should be able to:
- Select different symbols for each chart.
- Use different timeframes.
- Synchronize crosshairs.
- Synchronize symbols.
- Synchronize timeframes.
- Synchronize drawings where appropriate.
- Save layouts.
- Rename layouts.
- Duplicate layouts.
- Restore previous layouts.

Allow users to save multiple workspaces for different trading strategies.

---

# 9. WATCHLIST & MARKET SCANNER

Build an advanced watchlist system.

Features:
- Create multiple watchlists.
- Add and remove symbols.
- Drag-and-drop reordering.
- Real-time price updates.
- Daily percentage changes.
- Bid/ask prices where available.
- Market status.
- Symbol search.
- Custom columns.
- Sorting.
- Watchlist sharing.
- Import/export watchlists.

### Market screener

Build a market screener that allows users to filter supported assets by:

- Price.
- Percentage change.
- Volume.
- Volatility.
- Market capitalization where available.
- RSI.
- Moving Average position.
- MACD signals.
- Technical rating.
- Custom indicator conditions.

Support different screeners for Forex, stocks, cryptocurrencies, and other supported markets where the necessary data exists.

---

# 10. ALERT SYSTEM

Build a comprehensive alert engine.

Allow users to create alerts based on:

- Price crossing a level.
- Price moving above or below a level.
- Percentage price changes.
- Indicator conditions.
- Trendline breaks.
- Custom script conditions.
- Strategy conditions.

Alert settings:
- Once.
- Once per bar.
- Once per bar close.
- Repeating alerts.
- Expiration dates.

Notification methods:
- In-app notifications.
- Browser notifications.
- Email notifications.
- Webhook notifications.

Include an alert management panel with active, paused, expired, and triggered alerts.

Alerts should be processed reliably on the backend where necessary, rather than relying exclusively on an open browser tab.

---

# 11. ECONOMIC CALENDAR & FINANCIAL NEWS

Create an integrated economic calendar.

Include:
- Economic events.
- Country.
- Currency.
- Event name.
- Date and time.
- Impact level.
- Previous value.
- Forecast.
- Actual result.

Impact levels:
- Low.
- Medium.
- High.

Allow filtering by currency, country, impact, and date.

Add market news covering:
- Forex.
- Commodities.
- Indices.
- Stocks.
- Cryptocurrency.
- Central bank announcements.
- Economic developments.

Include a clear source attribution for news and economic data.

---

# 12. COMMUNITY & SOCIAL TRADING FEATURES

Build a complete community system inspired by TradingView's social features.

Users should be able to share their chart analyses and trading ideas with other users.

### Trading ideas

Allow users to:
- Publish chart analyses.
- Attach chart screenshots.
- Share interactive chart snapshots.
- Add entry levels.
- Add stop-loss levels.
- Add take-profit levels.
- Explain their trading thesis.
- Select bullish, bearish, or neutral sentiment.
- Choose market and timeframe.
- Categorize their ideas.

### Community interactions

Implement:
- Likes.
- Comments.
- Replies.
- Bookmarks.
- Reposts.
- User following.
- User profiles.
- Followers and following counts.
- Notifications.
- Trending ideas.
- Popular analysts.
- Recent publications.
- Searchable trading ideas.

Users should have public profiles showing their published analyses and community activity.

### Chart sharing

Users should be able to share a chart through:
- Public URLs.
- Private links.
- Downloadable chart images.
- Interactive chart snapshots.
- Embedded charts where permitted.

A shared chart should preserve its symbol, timeframe, visible indicators, drawing objects, and chart settings.

Allow viewers to open a shared chart in their own workspace.

---

# 13. CHART EXPORT, DOWNLOAD & REPORTING

Implement professional chart export functionality.

Users should be able to:

- Download charts as PNG.
- Download charts as JPEG.
- Export chart data as CSV.
- Copy chart images to clipboard.
- Print charts.
- Generate PDF analysis reports.
- Share charts through public or private links.

### PDF analysis reports

Allow users to create professional analysis reports containing:

- Chart screenshot.
- Symbol.
- Timeframe.
- Analysis title.
- Market direction.
- Entry zone.
- Stop loss.
- Take profit.
- Risk/reward ratio.
- Technical indicators.
- Drawing annotations.
- Written analysis.
- Publication date.

Reports should look professional and be suitable for sharing with clients, students, trading communities, or personal records.

---

# 14. BAR REPLAY & HISTORICAL MARKET REPLAY

Implement a historical chart replay feature.

Users should be able to:

- Select a historical starting date.
- Replay candles one at a time.
- Play and pause.
- Adjust playback speed.
- Move forward and backward.
- Change playback speed.
- Hide future price information.
- Apply indicators during replay.
- Practice their trading strategy.
- Record simulated trades.

Make replay useful for Forex traders practicing ICT, price action, and other technical strategies.

Ensure future candles are not exposed to the chart during replay.

---

# 15. USER AUTHENTICATION & PERSONAL ACCOUNTS

Build a complete user authentication system.

Features:
- Email registration.
- Email verification.
- Login.
- Password reset.
- Google authentication where supported.
- User profiles.
- Profile pictures.
- User preferences.
- Theme preferences.
- Saved indicators.
- Saved scripts.
- Saved watchlists.
- Saved drawings.
- Saved chart layouts.
- Saved trading ideas.
- Account settings.

All user-specific data must be persisted in the database and restored when the user logs back in.

---

# 16. SUBSCRIPTION & PREMIUM FEATURE ARCHITECTURE

Although the initial goal is to offer generous access to advanced charting functionality, architect the application to support subscription tiers in the future.

Do not unnecessarily restrict features during development.

Create a flexible entitlement system that can support:
- Free accounts.
- Professional accounts.
- Premium accounts.

The application should be capable of supporting different limits for:
- Indicators.
- Simultaneous charts.
- Watchlists.
- Alerts.
- Saved layouts.
- Historical data.
- Script execution.
- Backtesting.

Do not hardcode subscription checks throughout the application.

---

# 17. TECHNICAL ARCHITECTURE

Use a modern, maintainable, scalable technology stack.

Preferred technologies:

### Frontend
- React.
- TypeScript.
- Vite or Next.js.
- Tailwind CSS.
- Modern component architecture.
- Zustand or an equivalent state management solution.
- TanStack Query.
- Monaco Editor.
- A professional charting engine.

### Backend
- Supabase or an appropriate scalable backend.
- PostgreSQL.
- Supabase Auth.
- Supabase Realtime where appropriate.
- Edge Functions or dedicated backend services.
- WebSocket infrastructure for live market data.

### Infrastructure
- Secure API key management.
- Environment variables.
- Database migrations.
- Row Level Security.
- Caching.
- Background jobs.
- Logging.
- Error monitoring.
- Rate limiting.
- Provider abstraction.
- Production deployment configuration.

Use reusable components, clean architecture, strong typing, and separation of concerns.

Avoid massive components, duplicated logic, unnecessary dependencies, and hardcoded mock data.

---

# 18. PERFORMANCE & RESPONSIVENESS

Performance is extremely important.

Optimize for:
- Fast initial loading.
- Smooth chart rendering.
- Large historical datasets.
- Efficient WebSocket updates.
- Minimal unnecessary re-renders.
- Efficient state management.
- Lazy-loaded modules.
- Background calculations where appropriate.
- Proper caching.
- Memory management.

Support:
- Desktop.
- Laptop.
- Tablet.
- Mobile.

Desktop should receive the full professional trading-terminal experience.

On mobile, intelligently adapt the charting interface rather than simply shrinking the desktop layout.

---

# 19. IMPORTANT DEVELOPMENT RULES

Follow these rules throughout development:

1. Never create a static UI that pretends to be functional.
2. Never use fake market data and present it as live data.
3. Never implement buttons that do nothing.
4. Never use placeholder functionality without clearly identifying it.
5. Never sacrifice chart performance for unnecessary visual effects.
6. Never compromise the integrity of historical price data.
7. Never expose API keys in frontend code.
8. Never execute arbitrary user scripts without sandboxing.
9. Never claim a feature is complete until it has been tested.
10. Preserve existing functionality when introducing new features.
11. Use clean, reusable, maintainable TypeScript code.
12. Handle loading, empty, error, and disconnected states properly.
13. Ensure chart drawings and indicators persist correctly.
14. Ensure all important features work across supported browsers.
15. Use real provider integrations wherever possible.

When a feature requires an external API, identify the provider, its limitations, its pricing, and its licensing requirements.

If a feature cannot be implemented with the selected library, find an appropriate alternative rather than quietly omitting it.

---

# 20. DEVELOPMENT WORKFLOW

Do not attempt to build everything in one giant component or generate an enormous amount of untested code.

Approach the project in carefully organized development phases.

### Phase 1: Foundation
- Project setup.
- Design system.
- Application layout.
- Navigation.
- Authentication.
- Database schema.
- Theme management.

### Phase 2: Core charting
- Chart engine.
- Symbol search.
- Market categories.
- OHLC data.
- Historical data.
- Live price updates.
- Timeframes.
- Chart types.

### Phase 3: Technical analysis
- Indicators.
- Drawing tools.
- Chart settings.
- Multi-chart layouts.
- Watchlists.

### Phase 4: Advanced trading tools
- Script editor.
- Custom indicators.
- Strategy tester.
- Bar replay.
- Alerts.

### Phase 5: Community
- Trading ideas.
- Profiles.
- Comments.
- Likes.
- Following.
- Chart sharing.

### Phase 6: Productivity
- Chart exports.
- PDF reports.
- CSV downloads.
- Economic calendar.
- Financial news.
- Market screener.

### Phase 7: Production readiness
- Security.
- Performance optimization.
- Testing.
- Error handling.
- Deployment.
- Documentation.

After each phase:
- Run the application.
- Test implemented functionality.
- Fix errors.
- Check responsiveness.
- Verify database persistence.
- Document what has been completed.
- Identify what remains.

Do not move forward while critical functionality in the current phase is broken.

---

# 21. FINAL EXPECTATION

I want the finished application to feel like a genuine competitor to TradingView.

A Forex trader should be able to open the application, search for XAUUSD, load historical candles, watch live price movements, switch between H4, H1, M15, and M5, add RSI and TDI, draw Fibonacci retracements, mark liquidity levels, create custom indicators, backtest strategies, set alerts, save chart layouts, and publish their analysis to a community.

A stock trader should be able to perform the same workflow with supported stocks and ETFs.

A cryptocurrency trader should be able to analyze supported crypto pairs with live and historical data.

All these experiences should exist within one cohesive application.

**Quality expectations:**

- Visually comparable to TradingView's professional charting interface.
- Functionally comprehensive.
- Smooth and responsive.
- Technically reliable.
- Secure.
- Scalable.
- Easy to navigate.
- Designed for real traders, not just demonstrations.

The final product should not feel like a clone made for a portfolio. It should feel like a serious financial technology product that traders can actually use every day.

## YOUR FIRST TASK

Before writing code:

1. Inspect the existing project and its current architecture, if one exists.
2. Evaluate the most suitable charting library and its licensing restrictions.
3. Research viable market data providers and their actual free-tier capabilities.
4. Identify features that require custom implementation.
5. Design the database schema and application architecture.
6. Create a detailed implementation roadmap.
7. Identify technical risks, especially Pine Script compatibility, live market data, historical data depth, and data redistribution rights.

Then begin implementing Phase 1.

Do not stop after presenting the architecture or roadmap. Continue building the actual application, following the development phases above.

When you encounter a technical limitation, explain it and propose the most practical alternative. Prioritize a working, reliable product over impressive but nonfunctional demonstrations.

========NEW ADDED INSTRUCTIONS, MUST FOLLOW=====
PROJECT CONTINUITY AND COLLABORATION INSTRUCTIONS

You are working on a long-term software development project that will be continued by multiple Claude Code accounts.
Your responsibility is not just to write code but to maintain project continuity so another Claude account can seamlessly continue development without restarting or duplicating completed work.

Documentation responsibilities

Maintain these files in the project root:

1. CLAUDE.md – Permanent project instructions, architecture, coding conventions and development rules.

2. PROJECT_STATUS.md – Current project architecture, implemented features, technologies, integrations and overall development progress.

3. HANDOFF.md – Exact development state, most recent changes, unfinished work, current bugs and the precise next steps.

4. TODO.md – Outstanding features, tasks and priorities.

Mandatory rules:
- Before making changes, inspect the existing codebase and documentation.
- Never recreate the application from scratch unless explicitly instructed.
- Never remove working functionality just to implement a new feature.
- Preserve the existing architecture and coding conventions unless a change is necessary.
- Document important technical decisions and explain why they were made.
- Record failed implementation attempts and explain why they failed.
- Never claim a feature works without testing it.
- Keep track of unresolved errors and dependencies.
- Do not overwrite existing project documentation unnecessarily.

Handover protocol:
whenever you are approaching a usage limit from 90-95%:
1. Finish or safely pause the current operation.
2. Update PROJECT_STATUS.md.
3. Update HANDOFF.md with:
- What you were working on.
- What you successfully completed.
- Files you created or modified.
- What is partially implemented.
- What remains unfinished.
- Known bugs and errors.
- Any failed approaches and their reasons.
- The exact next action another developer should take.
4. Update TODO.md.
5. Verify that your documentation reflects the actual state of the codebase.
6. Report whether the latest changes have been tested and whether there are uncommitted changes.

The next account must not start implementing until it has inspected the handoff and verified the current repository state.
Never assume that the previous account successfully completed a task just because HANDOFF.md says so. Verify the actual code.

GITHUB AND VERSION CONTROL RULES:

GitHub is the shared source of truth.

- Never assume another account's private conversation history is accessible.
- Never depend on information that exists only in another account's chat.
- Never overwrite another developer's work without inspecting it.
- Never delete branches, rewrite history or perform destructive Git operations without explicit authorization.
- Do not create unnecessary branches.
- Do not work on conflicting changes simultaneously.
- Keep commits focused and descriptive when committing is supported.
- Do not push changes without authorization if the connector requires separate approval.
- Confirm the latest repository state before starting a new development session.
If a previous account left uncommitted changes or incomplete edits, explain the situation before proceeding.

Instructions for the next Claude account:
The next account must read CLAUDE.md, PROJECT_STATUS.md, HANDOFF.md and TODO.md before making changes.

It must inspect the relevant source files, understand the current implementation and continue from the last confirmed working state.

Do not restart, redesign or rebuild completed features.

The project must be treated as one continuous development project regardless of which Claude account is currently working on it.
