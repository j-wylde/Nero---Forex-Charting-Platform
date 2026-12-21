import 'server-only';
import {
  BIQUOTE_BATCH, BIQUOTE_INTERVALS, BIQUOTE_MAX_BARS, parseOhlc, parseQuotes,
} from '../biquote/protocol';
import { biquoteConfigured, biquoteGet } from '../server/biquoteClient';
import { biquoteStream } from '../server/biquoteStream';
import { MarketError, type Quote } from '../types';
import type { MarketDataProvider } from './types';

export const biquote: MarketDataProvider = {
  id: 'biquote',
  label: 'BiQuote',
  requiresKey: false,
  isConfigured: biquoteConfigured,
  intervals: BIQUOTE_INTERVALS.map(({ code, timeframe }) => ({ code, timeframe })),
  maxBarsPerRequest: BIQUOTE_MAX_BARS,
  liveMode: () => ({ kind: 'sse' }),
  // BiQuote keeps a rolling window of each interval (for example 300 one-minute
  // bars), so the oldest bars are where its window starts, not where the market began.
  windowedHistory: true,

  async fetchBars({ symbol, interval, limit, before }) {
    if (!BIQUOTE_INTERVALS.some((i) => i.code === interval)) throw new MarketError('unsupported', `BiQuote has no ${interval} bars`);
    const query: Record<string, string> = { interval, limit: String(Math.max(1, Math.min(limit, BIQUOTE_MAX_BARS))) };
    if (before) query.to = new Date((before - 1) * 1000).toISOString();
    const { bars: rows } = parseOhlc(await biquoteGet(`/api/${encodeURIComponent(symbol)}/ohlc`, query, symbol));
    const bars = before ? rows.filter((bar) => bar.time < before) : rows;
    return { bars, hasMore: bars.length > 0 };
  },

  async fetchQuotes(symbols) {
    const found = new Map<string, ReturnType<typeof parseQuotes>[number]>();
    const failed = new Map<string, string>();
    for (let i = 0; i < symbols.length; i += BIQUOTE_BATCH) {
      const batch = symbols.slice(i, i + BIQUOTE_BATCH);
      try {
        for (const quote of parseQuotes(await biquoteGet('/api/latest', { symbols: batch.map((s) => s.code) }))) found.set(quote.symbol, quote);
      } catch (error) {
        const message = error instanceof MarketError ? error.message : 'BiQuote failed';
        for (const s of batch) failed.set(s.code, message);
      }
    }
    return symbols.map(({ id, code }): Quote => {
      const base: Quote = { symbol: id, price: null, change: null, changePercent: null, bid: null, ask: null, source: 'biquote' };
      const quote = found.get(code);
      if (!quote) return { ...base, error: failed.get(code) ?? 'Not offered by BiQuote' };
      const percent = quote.dayPercent;
      return {
        ...base,
        price: quote.price,
        bid: quote.bid,
        ask: quote.ask,
        // The change is derived from BiQuote's own percentage on the day.
        change: percent === null ? null : quote.price - quote.price / (1 + percent / 100),
        changePercent: percent,
      };
    });
  },

  stream: (symbol, _interval, signal) => biquoteStream(symbol, signal),
};
