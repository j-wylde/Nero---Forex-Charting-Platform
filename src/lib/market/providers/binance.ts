import 'server-only';
import { MarketError, type Candle, type Quote } from '../types';
import { fetchJson, RateLimiter } from '../server/http';
import type { MarketDataProvider } from './types';

/** Public market-data-only host; no API key exists or is needed. */
const BASE = () => process.env.BINANCE_REST_URL || 'https://data-api.binance.vision';
const PAGE = 1000;
const limiter = new RateLimiter(50, 20);

type Kline = [number, string, string, string, string, string, ...unknown[]];

interface Ticker24h {
  symbol: string;
  lastPrice: string;
  priceChange: string;
  priceChangePercent: string;
  bidPrice: string;
  askPrice: string;
}

function guard() {
  const wait = limiter.take();
  if (wait) throw new MarketError('rate_limited', 'Too many Binance requests', wait);
}

export function parseKlines(rows: Kline[]): Candle[] {
  return rows.map((r) => ({
    time: Math.floor(r[0] / 1000),
    open: Number(r[1]),
    high: Number(r[2]),
    low: Number(r[3]),
    close: Number(r[4]),
    volume: Number(r[5]),
  }));
}

const same = (code: string, timeframe = code) => ({ code, timeframe });

export const binance: MarketDataProvider = {
  id: 'binance',
  label: 'Binance',
  requiresKey: false,
  isConfigured: () => process.env.DISABLE_BINANCE !== 'true',
  maxBarsPerRequest: PAGE,
  intervals: [
    same('1s'), same('1m'), same('3m'), same('5m'), same('15m'), same('30m'),
    same('1h'), same('2h'), same('4h'), same('6h'), same('8h'), same('12h'),
    same('1d', '1D'), same('3d', '3D'), same('1w', '1W'), same('1M'),
  ],
  liveMode: () => ({ kind: 'binance-ws' }),

  async fetchBars({ symbol, interval, limit, before }) {
    guard();
    const size = Math.min(limit, PAGE);
    const query = new URLSearchParams({ symbol, interval, limit: String(size) });
    if (before) query.set('endTime', String(before * 1000 - 1));
    const rows = await fetchJson<Kline[]>('binance', `${BASE()}/api/v3/klines?${query}`);
    if (!Array.isArray(rows)) throw new MarketError('upstream', 'binance returned an unexpected response');
    return { bars: parseKlines(rows), hasMore: rows.length === size };
  },

  async fetchQuotes(symbols) {
    guard();
    const query = encodeURIComponent(JSON.stringify(symbols.map((s) => s.code)));
    const rows = await fetchJson<Ticker24h[]>('binance', `${BASE()}/api/v3/ticker/24hr?symbols=${query}`);
    const byCode = new Map(rows.map((r) => [r.symbol, r]));
    return symbols.map(({ id, code }): Quote => {
      const row = byCode.get(code);
      return {
        symbol: id,
        price: row ? Number(row.lastPrice) : null,
        change: row ? Number(row.priceChange) : null,
        changePercent: row ? Number(row.priceChangePercent) : null,
        bid: row ? Number(row.bidPrice) : null,
        ask: row ? Number(row.askPrice) : null,
        source: 'binance',
        ...(row ? {} : { error: 'No data' }),
      };
    });
  },
};
