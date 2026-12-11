import 'server-only';
import { BRIDGE_INTERVALS, BRIDGE_MAX_BARS, isBridgeInterval } from '../bridge/protocol';
import {
  bridgeConfigured, bridgeQuote, bridgeSessionShift, bridgeStream, requestBars,
} from '../server/bridgeHub';
import { MarketError, type Quote } from '../types';
import type { MarketDataProvider } from './types';

/**
 * Any broker you can trade on MetaTrader 4 or 5, with no API of its own: an
 * Expert Advisor in your terminal supplies the broker's candles and prices, so
 * the chart shows exactly what the terminal shows. See mt-bridge/README.md.
 */
export const mt: MarketDataProvider = {
  id: 'mt',
  label: 'MetaTrader',
  // The broker's data is licensed to the account holder, so it is gated like a keyed broker's.
  requiresKey: true,
  isConfigured: bridgeConfigured,
  intervals: BRIDGE_INTERVALS.map(({ code, timeframe }) => ({ code, timeframe })),
  maxBarsPerRequest: BRIDGE_MAX_BARS,
  liveMode: () => ({ kind: 'sse' }),
  // How far back there is data depends on what the broker's server keeps for the terminal.
  windowedHistory: true,
  sessionShiftFor: bridgeSessionShift,

  async fetchBars({ symbol, interval, limit, before }) {
    if (!isBridgeInterval(interval)) throw new MarketError('unsupported', `MetaTrader has no ${interval} bars here`);
    const { bars, hasMore } = await requestBars(symbol, interval, before, limit);
    return { bars, hasMore };
  },

  async fetchQuotes(symbols) {
    return symbols.map(({ id, code }): Quote => {
      const base: Quote = { symbol: id, price: null, change: null, changePercent: null, bid: null, ask: null, source: 'mt' };
      const quote = bridgeQuote(code);
      if (quote === 'offline') return { ...base, error: 'Terminal not connected' };
      if (!quote) return { ...base, error: 'No price yet' };
      const change = quote.prevClose === null ? null : quote.bid - quote.prevClose;
      return {
        ...base,
        price: quote.bid,
        bid: quote.bid,
        ask: quote.ask,
        change,
        changePercent: change === null || !quote.prevClose ? null : (change / quote.prevClose) * 100,
      };
    });
  },

  stream: (symbol, interval, signal) => bridgeStream(symbol, interval, signal),
};
