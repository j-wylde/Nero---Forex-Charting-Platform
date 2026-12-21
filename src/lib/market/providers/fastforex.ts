import 'server-only';
import {
  FASTFOREX_INTERVALS, FASTFOREX_MAX_BARS, FASTFOREX_QUOTE_BATCH, INTERVAL_SECONDS, isMetal, parseOhlc, parseQuotes,
} from '../fastforex/protocol';
import { fastforexConfigured, fastforexGet } from '../server/fastforexClient';
import { fastforexStream } from '../server/fastforexStream';
import { MarketError, type Candle, type Quote } from '../types';
import type { MarketDataProvider, ProviderSymbol } from './types';

/** A window can fall wholly in a closed market: step back a few times before giving up. */
const WINDOWS = 5;
const DAY = 86_400;

async function window(symbol: string, interval: string, limit: number, end: number): Promise<Candle[]> {
  const metal = isMetal(symbol);
  const body = await fastforexGet(metal ? '/metals/ohlc/time-series' : '/fx/ohlc/time-series', {
    [metal ? 'instrument' : 'pair']: symbol,
    interval,
    limit: String(limit),
    // The end of the window in milliseconds; results come back as millisecond timestamps too.
    end: String(end * 1000),
    dtmfmt: 'TSP',
  });
  return parseOhlc(body).bars;
}

export const fastforex: MarketDataProvider = {
  id: 'fastforex',
  label: 'FastForex',
  requiresKey: true,
  isConfigured: fastforexConfigured,
  // Bars are built from the bid price. There are no 5-minute or 4-hour bars: longer
  // timeframes are built from these, and there is no volume.
  intervals: FASTFOREX_INTERVALS.map(({ code, timeframe }) => ({ code, timeframe })),
  maxBarsPerRequest: FASTFOREX_MAX_BARS,
  liveMode: () => ({ kind: 'sse' }),

  async fetchBars({ symbol, interval, limit, before }) {
    const seconds = INTERVAL_SECONDS[interval];
    if (!seconds) throw new MarketError('unsupported', `FastForex has no ${interval} bars`);
    const size = Math.max(1, Math.min(limit, FASTFOREX_MAX_BARS));
    let end = before ? before - 1 : Math.floor(Date.now() / 1000);
    for (let attempt = 0; attempt < WINDOWS; attempt += 1) {
      const rows = await window(symbol, interval, size, end);
      const bars = (before ? rows.filter((bar) => bar.time < before) : rows).sort((a, b) => a.time - b.time);
      if (bars.length) return { bars, hasMore: true };
      end -= Math.max(DAY, size * seconds);
    }
    return { bars: [], hasMore: false };
  },

  async fetchQuotes(symbols) {
    const found = new Map<string, { bid: number; ask: number | null }>();
    const failed = new Map<string, string>();
    const groups: [boolean, ProviderSymbol[]][] = [[false, symbols.filter((s) => !isMetal(s.code))], [true, symbols.filter((s) => isMetal(s.code))]];
    for (const [metal, group] of groups) {
      for (let i = 0; i < group.length; i += FASTFOREX_QUOTE_BATCH) {
        const batch = group.slice(i, i + FASTFOREX_QUOTE_BATCH);
        try {
          const body = await fastforexGet(metal ? '/metals/quote' : '/fx/quote', { [metal ? 'instruments' : 'pairs']: batch.map((s) => s.code).join(',') });
          for (const [code, quote] of parseQuotes(body)) found.set(code, quote);
        } catch (error) {
          const message = error instanceof MarketError ? error.message : 'FastForex failed';
          for (const s of batch) failed.set(s.code, message);
        }
      }
    }
    return symbols.map(({ id, code }): Quote => {
      const base: Quote = { symbol: id, price: null, change: null, changePercent: null, bid: null, ask: null, source: 'fastforex' };
      const quote = found.get(code);
      if (!quote) return { ...base, error: failed.get(code) ?? 'Not offered by FastForex' };
      // FastForex quotes carry no previous close, so no change is shown.
      return { ...base, price: quote.bid, bid: quote.bid, ask: quote.ask };
    });
  },

  stream: (symbol, _interval, signal) => fastforexStream(symbol, signal),
};
