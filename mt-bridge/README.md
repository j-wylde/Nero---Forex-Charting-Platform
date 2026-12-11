# MetaTrader bridge (Exness, XM, ICMarkets, any MT4/MT5 broker)

Lets the app chart the market data of **any broker you can trade on MetaTrader**, with or without a broker API.
An Expert Advisor (EA) running in *your own* terminal sends that broker's prices and candles to the app.
Prices are the broker's real ones. If the terminal is closed the chart says so; nothing is ever invented.

> **Status:** the server side is unit tested (`tests/bridge.test.ts`). `NeroBridge.mq5` and `NeroBridge.mq4`
> have **not been compiled in MetaEditor or run against a live terminal yet**. Expect to fix small compile
> errors on first build and please report them.

## Setup

1. **Server**: in `.env.local` set `MT_BRIDGE_TOKEN=<random string, at least 16 characters>` (never `NEXT_PUBLIC_`).
   In production the data is served only when `SITE_ACCESS_PASSWORD` is set (same rule as the other keyed brokers).
2. **Terminal**: copy `NeroBridge.mq5` (MT5) or `NeroBridge.mq4` (MT4) to `MQL5/Experts` or `MQL4/Experts`
   (File > Open Data Folder), open it in MetaEditor and press Compile.
3. **Allow the app address**: Tools > Options > Expert Advisors > tick *Allow WebRequest for listed URL* and add
   the app address, e.g. `http://localhost:3000` or your deployed `https://...`. Terminals can only call addresses on this list.
4. **Attach** the EA to any one chart, enable Algo Trading. Inputs:
   - `InpUrl` app address, `InpToken` the same secret, `InpName` a short name (letters, digits, hyphen, max 10), e.g. `exness`.
   - `InpSymbols` empty = everything in Market Watch. The symbols in Market Watch are the markets the app lists.
   - `InpServerTimezone` `auto` is right for most brokers.
5. In the app the broker appears as **MetaTrader** with symbols named as in your terminal (`XAUUSDm`, `EURUSD.r` ...).
   Chart ids look like `MT:exness.XAUUSDm`.

The EA never places, modifies or closes trades. It only reads prices and history.

## Behaviour and limits

- Timeframes read from the terminal: M1, M5, M15, M30, H1, H4, D1. Other timeframes (2h, weekly, monthly ...) are built from these.
  No sub-minute bars.
- Live updates arrive about every 0.4 s per active chart. History depth is whatever the terminal holds
  (raise *Max bars in chart* and scroll back to download more).
- The terminal must keep running (use a VPS for 24/7). Several terminals can connect at once (up to 5), each with its own `InpName`.
- Server clock: bars are converted to real UTC. `auto` measures the broker offset; GMT+2/+3 brokers that follow US daylight
  saving are detected as `NY+7`. On MT4 the offset cannot be measured while the market is closed, so the app assumes UTC and
  flags it; set `InpServerTimezone` explicitly (`UTC`, `NY+7`, or a zone such as `Europe/Athens`) to be exact. Exness servers run on UTC.
- Weekly/monthly bars built by the app align to UTC, not to the broker's clock.
- Licensing: this is your own broker account's data. Do not redistribute it to other people.
