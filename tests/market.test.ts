import { describe, expect, it } from 'vitest';
import { aggregateCandles, applyTick, LiveAggregator, mergeCandles, normalizeCandles } from '@/lib/market/candles';
import { marketState } from '@/lib/market/sessions';
import { findSymbol, listingsFor, searchSymbols, SYMBOLS } from '@/lib/market/symbols';
import { bucketStart, nextBarTime, parseTimeframe, PRESET_TIMEFRAMES, requireTimeframe } from '@/lib/market/timeframes';
import type { Candle } from '@/lib/market/types';

const utc = (iso: string) => Date.parse(iso) / 1000;
const tf = requireTimeframe;
const c = (time: number, open: number, high: number, low: number, close: number, volume = 1): Candle => ({ time, open, high, low, close, volume });

describe('timeframes', () => {
  it('parses and normalises input', () => {
    expect(parseTimeframe('60')?.id).toBe('1h');
    expect(parseTimeframe('24h')?.id).toBe('1D');
    expect(parseTimeframe('120s')?.id).toBe('2m');
    expect(parseTimeframe('7')?.id).toBe('7m');
    expect(parseTimeframe('1M')?.unit).toBe('M');
    expect(parseTimeframe('1m')?.unit).toBe('m');
    expect(parseTimeframe('2d')?.id).toBe('2D');
  });
  it('rejects nonsense', () => {
    for (const bad of ['', '0m', '-5', '13M', 'abc', '5x', '99999']) expect(parseTimeframe(bad), bad).toBeNull();
  });
  it('accepts every preset', () => {
    for (const id of PRESET_TIMEFRAMES.flatMap((g) => g.ids)) expect(parseTimeframe(id)?.id).toBe(id);
  });
  it('aligns buckets', () => {
    const t = utc('2026-03-18T13:47:31Z'); // a Wednesday
    expect(bucketStart(t, tf('45m'))).toBe(utc('2026-03-18T13:30:00Z'));
    expect(bucketStart(t, tf('4h'))).toBe(utc('2026-03-18T12:00:00Z'));
    expect(bucketStart(t, tf('1W'))).toBe(utc('2026-03-16T00:00:00Z'));
    expect(bucketStart(t, tf('3M'))).toBe(utc('2026-01-01T00:00:00Z'));
    expect(bucketStart(t, tf('12M'))).toBe(utc('2026-01-01T00:00:00Z'));
  });
  it('restarts odd intraday intervals at midnight', () => {
    expect(bucketStart(utc('2026-03-19T00:03:00Z'), tf('7m'))).toBe(utc('2026-03-19T00:00:00Z'));
  });
  it('steps calendar months, including forex bars that open the evening before', () => {
    expect(nextBarTime(utc('2026-01-01T00:00:00Z'), tf('1M'))).toBe(utc('2026-02-01T00:00:00Z'));
    expect(nextBarTime(utc('2026-01-31T22:00:00Z'), tf('1M'))).toBe(utc('2026-02-28T22:00:00Z'));
    expect(nextBarTime(utc('2026-10-01T00:00:00Z'), tf('3M'))).toBe(utc('2027-01-01T00:00:00Z'));
  });
});

describe('candle integrity', () => {
  it('sorts, de-duplicates and rejects malformed rows without inventing bars', () => {
    const { candles, rejected } = normalizeCandles([
      c(300, 1, 2, 0.5, 1.5), c(100, 1, 2, 0.5, 1), c(300, 1, 3, 0.5, 2),
      c(200, 5, 4, 3, 5), c(400, Number.NaN, 2, 1, 1),
    ]);
    expect(candles.map((x) => x.time)).toEqual([100, 300]);
    expect(candles[1].high).toBe(3);
    expect(rejected).toBe(2);
  });
  it('merges overlapping pages with newer rows winning', () => {
    const merged = mergeCandles([c(1, 1, 1, 1, 1), c(2, 1, 1, 1, 1)], [c(2, 9, 9, 9, 9), c(3, 2, 2, 2, 2)]);
    expect(merged.map((x) => [x.time, x.close])).toEqual([[1, 1], [2, 9], [3, 2]]);
  });
  it('aggregates OHLCV', () => {
    const base = utc('2026-03-18T12:00:00Z');
    const out = aggregateCandles(
      [c(base, 10, 12, 9, 11, 5), c(base + 900, 11, 15, 10, 14, 6), c(base + 1800, 14, 14, 8, 9, 7), c(base + 2700, 9, 10, 9, 10, 1)],
      tf('45m'),
    );
    expect(out).toEqual([c(base, 10, 15, 8, 9, 18), c(base + 2700, 9, 10, 9, 10, 1)]);
  });
  it('does not double count repeated live updates', () => {
    const base = utc('2026-03-18T12:00:00Z');
    const live = new LiveAggregator(tf('45m'), [c(base, 10, 12, 9, 11, 5)]);
    live.push(c(base + 900, 11, 13, 11, 12, 2));
    const bar = live.push(c(base + 900, 11, 14, 11, 13, 4))!;
    expect(bar).toEqual(c(base, 10, 14, 9, 13, 9));
    expect(live.push(c(base + 2700, 13, 13, 13, 13, 1))).toEqual(c(base + 2700, 13, 13, 13, 13, 1));
    expect(live.push(c(base + 900, 1, 1, 1, 1))).toBeNull();
  });
  it('applies ticks using the provider bar alignment', () => {
    // A 4h bar aligned to 17:00 New York opens at 22:00 UTC in winter.
    const open = utc('2026-01-14T22:00:00Z');
    const last = c(open, 1.1, 1.2, 1.0, 1.15, 10);
    const tick = (time: number, price: number) => ({ time, price, bid: null, ask: null });
    expect(applyTick(last, tick(open + 100, 1.3), tf('4h'), false)).toEqual(c(open, 1.1, 1.3, 1.0, 1.3, 10));
    expect(applyTick(last, tick(open + 4 * 3600 + 5, 1.4), tf('4h'), false)).toEqual(c(open + 14400, 1.4, 1.4, 1.4, 1.4, 0));
    expect(applyTick(last, tick(open + 9 * 3600, 1.4), tf('4h'), false)?.time).toBe(open + 28800);
    expect(applyTick(last, tick(open - 1, 9), tf('4h'), false)).toBeNull();
  });
});

describe('market hours', () => {
  it('follows the forex week in New York time', () => {
    expect(marketState('forex', utc('2026-01-16T21:59:00Z'))).toBe('open'); // Fri 16:59
    expect(marketState('forex', utc('2026-01-16T22:00:00Z'))).toBe('closed'); // Fri 17:00
    expect(marketState('forex', utc('2026-01-18T21:59:00Z'))).toBe('closed'); // Sun 16:59
    expect(marketState('forex', utc('2026-01-18T22:00:00Z'))).toBe('open');
    expect(marketState('crypto', utc('2026-01-17T12:00:00Z'))).toBe('open');
  });
  it('knows regular stock hours', () => {
    expect(marketState('stocks', utc('2026-01-14T14:29:00Z'))).toBe('closed');
    expect(marketState('stocks', utc('2026-01-14T14:30:00Z'))).toBe('open');
  });
});

describe('symbols', () => {
  it('covers the requested markets', () => {
    const ids = ['EURUSD', 'GBPCAD', 'XAUUSD', 'XAGUSD', 'XPTUSD', 'XPDUSD', 'US30', 'NAS100', 'US500', 'GER40', 'UK100', 'JP225', 'USOIL', 'UKOIL', 'NATGAS', 'BTCUSD', 'ETHUSD', 'SOLUSD', 'XRPUSD', 'AAPL', 'SPY'];
    for (const id of ids) expect(findSymbol(id), id).toBeDefined();
  });
  it('lists each market once per broker, under a broker-prefixed id', () => {
    expect(new Set(SYMBOLS.map((s) => s.id)).size).toBe(SYMBOLS.length);
    for (const s of SYMBOLS) {
      expect(s.id).toBe(`${s.source.toUpperCase()}:${s.ticker}`);
      expect(s.code, s.id).toBeTruthy();
    }
    expect(listingsFor('XAUUSD').map((s) => [s.source, s.code])).toEqual([['deriv', 'frxXAUUSD'], ['capital', 'GOLD'], ['biquote', 'XAUUSD'], ['fastforex', 'XAUUSD']]);
    expect(listingsFor('BTCUSD').map((s) => s.source)).toEqual(['binance', 'deriv', 'capital', 'biquote']);
  });
  it('reads a plain ticker saved earlier as its preferred broker', () => {
    expect(findSymbol('BTCUSD')!.id).toBe('BINANCE:BTCUSD');
    expect(findSymbol('XAUUSD')!.id).toBe('DERIV:XAUUSD');
    expect(findSymbol('USOIL')!.id).toBe('CAPITAL:USOIL');
    expect(findSymbol('CAPITAL:XAUUSD')!.source).toBe('capital');
    expect(findSymbol('OTHER:EURUSD')).toBeUndefined();
  });
  it('searches by symbol and name, narrowed to a broker when asked', () => {
    expect(searchSymbols('xau')[0].ticker).toBe('XAUUSD');
    expect(searchSymbols('gold')[0].ticker).toBe('XAUUSD');
    expect(searchSymbols('eur/usd')[0].ticker).toBe('EURUSD');
    expect(searchSymbols('', 'crypto').every((s) => s.category === 'crypto')).toBe(true);
    const capital = searchSymbols('', 'all', 'capital');
    expect(capital.length).toBeGreaterThan(0);
    expect(capital.every((s) => s.source === 'capital')).toBe(true);
  });
});
