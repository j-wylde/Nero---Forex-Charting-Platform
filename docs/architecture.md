# Architecture

This document records the runtime decision for the Pine scripting integration.

## Pine script execution

- The app routes user script requests through `src/lib/script/script.worker.ts` to `runPineScript()`.
- PineTS receives only native `//@version=5` or `//@version=6` source. The UI adapter does not enable PineTS trusted-JavaScript mode, callbacks, third-party providers, or library resolvers.
- Worker termination remains the outer hard deadline; PineTS also receives a max loop budget and an execution deadline. The Worker boundary is required because a deadline checked on the executing thread cannot interrupt a single blocking synchronous operation.
- PineTS 0.14.0's native Pine implementation transpires and validates a closed-world artifact before executing generated JavaScript with `Function`. This is a deliberate dependency-specific exception to the earlier application-level rule forbidding `eval`/`Function`; the app itself does not compile user strings and only enables the library's verified Pine source path. Keep execution in the disposable Worker; do not run it in the UI/main thread or use trusted-JavaScript mode.
- Market data is passed as the chart's current broker candle array. Never configure a second provider as a fallback. Verify secondary-timeframe requests before treating them as supported.
- PineTS runtime support is experimental and not full TradingView compatibility. The adapter may omit some render details and strategy metrics; warn rather than presenting unsupported output as complete.
- `pinets` is AGPL-3.0-only. See `THIRD_PARTY_NOTICES.md` and the package's complete license. Check corresponding-source obligations before distribution or network deployment.

