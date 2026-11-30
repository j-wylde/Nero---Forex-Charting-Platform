'use client';

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { Category, ProviderId } from '@/lib/market/types';
import type { Filter, ScreenValues } from '@/lib/screener/screen';
import { safeStorage } from './storage';

export interface ScreenRow {
  symbol: string;
  values: ScreenValues;
  source: string;
  /** Result of the chosen script condition on the last completed bar. */
  script?: boolean;
}

export type ScreenUniverse = Category | 'all' | 'watchlist';

interface ScreenerState {
  universe: ScreenUniverse;
  timeframe: string;
  /** Which broker's markets to scan; "preferred" takes each market once. */
  source: ProviderId | 'preferred';
  filters: Filter[];
  scriptId: string;
  scriptCondition: string;
  /** The last scan, kept so reopening costs nothing. */
  scan: { key: string; rows: ScreenRow[]; failures: Array<{ symbol: string; reason: string }>; at: number } | null;
}

export const useScreener = create<ScreenerState>()(
  persist(
    (): ScreenerState => ({
      universe: 'crypto', timeframe: '1D', source: 'preferred', filters: [], scriptId: '', scriptCondition: '', scan: null,
    }),
    {
      name: 'forexcharts.screener',
      version: 1,
      storage: createJSONStorage(() => safeStorage),
      partialize: ({ scan: _, ...rest }) => rest,
    },
  ),
);
