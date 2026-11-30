import type { StateStorage } from 'zustand/middleware';

/** localStorage can be missing, blocked or full; the app must keep working. */
export const safeStorage: StateStorage = {
  getItem: (key) => {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  setItem: (key, value) => {
    try { localStorage.setItem(key, value); } catch { /* state stays in memory */ }
  },
  removeItem: (key) => {
    try { localStorage.removeItem(key); } catch { /* nothing to remove */ }
  },
};
