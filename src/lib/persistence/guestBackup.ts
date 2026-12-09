import { pickPersisted, sanitizePersisted, type PersistedState } from '@/store/workspace';

export const GUEST_BACKUP_KEY = 'forexcharts.guest-backup';

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Keeps the guest workspace aside when someone signs in, because signing in copies it into the
 * account and signing out removes the account's data from this browser. An existing copy is
 * never overwritten.
 */
export function keepGuestWorkspace(storage: KeyValueStorage, state: PersistedState): void {
  if (state.ownerId !== null || storage.getItem(GUEST_BACKUP_KEY)) return;
  storage.setItem(GUEST_BACKUP_KEY, JSON.stringify(pickPersisted(state)));
}

/** The guest workspace kept at sign-in, or null. Reading it removes it. */
export function takeGuestWorkspace(storage: KeyValueStorage): PersistedState | null {
  const raw = storage.getItem(GUEST_BACKUP_KEY);
  if (!raw) return null;
  storage.removeItem(GUEST_BACKUP_KEY);
  try {
    return { ...sanitizePersisted(JSON.parse(raw)), ownerId: null };
  } catch {
    return null;
  }
}
