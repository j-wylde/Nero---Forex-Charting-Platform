# Risks and limits

| Risk | Impact | Response |
|---|---|---|
| **Redistribution rights** | Free keys do not allow showing data to other users. Blocks public launch, community charts and embeds with live data | Keep personal deployments password protected; sign commercial licences before launch |
| **Forex data access** | Depends on Deriv's public websocket and the owner's Capital.com account. Either can change or refuse access | Run `check:providers`; two independent brokers; paid vendor if the product goes public |
| **Trading-capable API key** | A leaked Capital.com key and password could be used to trade | Demo key, server only, never committed, site password in production |
| **Calendar feed** | Unofficial dependency, rate limited, terms restrict automated use, no results | Hourly cache, can be disabled; licensed calendar before public use |
| **Live data reliability** | Free sources have no service guarantee; hosts may be region blocked or change endpoints | Status label, reconnect, choice of broker; a licensed vendor for production |
| **Forex has no central market** | Prices, highs, lows and volume differ between providers and from TradingView | Show the source; never mix sources in one series |
| **History depth** | Varies by vendor, asset and interval; limits backtests and replay | Show where history ends; store licensed history server side later |
| **Pine Script compatibility** | A full v6 implementation is very large and the language keeps changing | Own Pine-inspired language, grown incrementally with a published compatibility list. No compatibility claim until tested. PineTS is AGPL-3.0 or commercial: using it in a closed-source network service needs their commercial licence |
| **Running user scripts** | Code execution and denial of service | Interpret an AST (never `eval`), inside a Worker with step, memory and time limits |
| **Backtest accuracy** | Bar data hides the order of intrabar moves | Orders fill on later bars under fixed, cautious rules; spread and slippage settings. Lower-timeframe fills are not built |
| **Alerts need a server** | Alerts run only while a tab is open, and browser tabs sleep | Dedicated always-on worker; counts against provider limits |
| **Scaling** | In-memory cache and limits are per instance; SSE on serverless is time limited | Shared cache (Redis) and a streaming service before multi-user use |
| **Branding** | The brief asks for a TradingView replica | Match workflow, not identity: own name, colours and icons; no copied assets or code. Advanced Charts is not licensed for personal projects |

## Hosted service limits

Supabase's free plan lists 500 MB database, 50,000 monthly active users, and pauses projects after a week without activity (<https://supabase.com/pricing>).

PineTS licensing: <https://github.com/LuxAlgo/PineTS/wiki>.
