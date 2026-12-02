'use client';

import { create } from 'zustand';
import type { NewsItem } from '@/lib/news/feed';

/** The story open in the news panel; kept whole so a refresh cannot take it away. */
interface NewsView {
  article: NewsItem | null;
  open(article: NewsItem): void;
  close(): void;
}

export const useNewsView = create<NewsView>((set) => ({
  article: null,
  open: (article) => set({ article }),
  close: () => set({ article: null }),
}));
