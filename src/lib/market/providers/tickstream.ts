import 'server-only';
import {
  barsFromTrades, parseQuote, parseTrades, TICKSTREAM_MAX_TICKS,
} from '../tickstream/protocol';
import {
  tickstreamConfigured, tickstreamDelay, tickstreamGet, tickstreamHistoryDays,
} from '../server/tickstreamClient';
import { tickstreamStream } from '../server/tickstreamStream';
import { MarketError, type Quote } from '../types';
import type { MarketDataProvider } from './types';

/** Bars per request: a window this long is asked for, and fewer come back when trades are dense. */
const BARS = 300;
const MINUTE = 60;
/** A window can fall wholly in a closed market: step back a few times before giving up. */
const WINDOWS = 6;

export const tickstream: MarketDataProvider = {
  id: 'tickstream',
  label: 'Tick-stream',
  requiresKey: true,
  isConfigured: tickstreamConfigured,
  // The API has trades, not candles: one-minute bars are built from them and
  // longer timeframes are built from those. There is no daily or longer bar.
  intervals: [{ code: '1m', timeframe: '1m' }],
  maxBarsPerRequest: BARS,
  liveMode: () => ({ kind: 'sse' }),
  windowedHistory: true,
  delaySeconds: tickstreamDelay,

  async fetchBars({ symbol, interval, limit, before }) {
    if (interval !== '1m') throw new MarketError('unsupported', `Tick-stream has no ${interval} bars`);
    const now = Math.floor(Date.now() / 1000);
    const oldestAllowed = now - tickstreamHistoryDays() * 86_400;
    const size = Math.min(limit, BARS);
    let end = before ? before - 1 : now;
    for (let attempt = 0; attempt < WINDOWS; attempt += 1) {
      if (end <= oldestAllowed) break;
      const start = Math.max(oldestAllowed, end - size * MINUTE);
      const body = await tickstreamGet<unknown>('/ticks', {
        symbol, start: String(start), end: String(end), limit: String(TICKSTREAM_MAX_TICKS), order: 'desc',
      });
      const { trades, truncated } = parseTrades(body);
      if (trades.length) {
        let bars = barsFromTrades(trades);
        // Newest trades come first, so a cut-off response lacks the start of its oldest minute.
        if (truncated && bars.length > 1) bars = bars.slice(1);
        bars = before ? bars.filter((b) => b.time < before) : bars;
        if (bars.length) return { bars, hasMore: bars[0].time > oldestAllowed + MINUTE };
      }
      end = start - 1;
    }
    return { bars: [], hasMore: false };
  },

  async fetchQuotes(symbols) {
    return Promise.all(symbols.map(async ({ id, code }): Promise<Quote> => {
      const base: Quote = { symbol: id, price: null, change: null, changePercent: null, bid: null, ask: null, source: 'tickstream' };
      try {
        const { price, bid, ask } = parseQuote(await tickstreamGet<unknown>('/quote', { symbol: code }));
        return price === null ? { ...base, error: 'No price' } : { ...base, price, bid, ask };
      } catch (error) {
        return { ...base, error: error instanceof MarketError ? error.message : 'Tick-stream failed' };
      }
    }));
  },

  stream: (symbol, _interval, signal) => tickstreamStream(symbol, signal),
};
