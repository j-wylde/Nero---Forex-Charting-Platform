'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchCandles } from '@/lib/feed/api';
import { useMarket } from '@/store/markets';

/** About seven years of round-the-clock trading, or eight of weekdays. */
const BARS = 2000;

/** The market's daily bars, for performance and seasonal figures. */
export function useDailyBars(symbol: string) {
  const market = useMarket(symbol);
  const query = useQuery({
    queryKey: ['daily', symbol],
    queryFn: ({ signal }) => fetchCandles({ symbol, timeframe: '1D', limit: BARS, signal }),
    staleTime: 5 * 60_000,
    refetchInterval: 5 * 60_000,
    retry: 1,
  });
  // Seconds to add to a bar's time to get its trading date.
  const shift = market.category === 'crypto' ? 0 : (query.data?.sessionShift ?? 0);
  return { ...query, bars: query.data?.candles ?? [], shift };
}
