'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { fetchNews } from '@/lib/feed/api';
import { useReplay } from '@/store/replay';

const REFRESH_MS = 5 * 60_000;

/** News about a market. Off during bar replay, because today's headlines would show the future. */
export function useNews(symbol: string) {
  const replaying = useReplay((s) => s.status !== 'off');
  const query = useQuery({
    queryKey: ['news', symbol],
    queryFn: ({ signal }) => fetchNews(symbol, signal),
    enabled: !replaying,
    staleTime: REFRESH_MS,
    refetchInterval: REFRESH_MS,
    retry: false,
  });
  return { ...query, replaying };
}

/** The current time, refreshed so "5 min ago" stays true without a reload. */
export function useClock(ms = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}
