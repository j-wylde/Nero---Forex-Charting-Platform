import { findSymbol } from '@/lib/market/symbols';
import type { Drawing } from '@/lib/drawings/model';
import type { Limits } from '@/lib/entitlements';
import {
  defaultPersisted, pickPersisted, sanitizePersisted,
  type Layout, type PersistedState, type Preferences, type Watchlist, type WorkspaceState,
} from '@/store/workspace';

/** Whole lists stored as one JSON document each. */
export const DOCUMENT_KEYS = { alerts: 'alerts', alert_log: 'alertLog', journal: 'journal', scripts: 'scripts' } as const;
export type DocumentKind = keyof typeof DOCUMENT_KEYS;

export type RemotePreferences = Preferences & { watchlistOrder?: string[] };

export interface RemoteState {
  preferences: RemotePreferences | null;
  watchlists: Watchlist[] | null;
  /** null when the database has no document table yet (migration 0002). */
  documents: Partial<Record<DocumentKind, unknown[]>> | null;
  drawings: Record<string, Drawing[]>;
  layouts: Layout[];
  limits: Limits;
}

export interface Repository {
  load(): Promise<RemoteState>;
  savePreferences(preferences: RemotePreferences): Promise<void>;
  saveWatchlist(list: Watchlist): Promise<void>;
  deleteWatchlist(name: string): Promise<void>;
  saveDocument(kind: DocumentKind, data: unknown[]): Promise<void>;
  saveDrawings(symbol: string, drawings: Drawing[]): Promise<void>;
  saveLayout(layout: Layout): Promise<void>;
  deleteLayout(id: string): Promise<void>;
}

export type SyncStatus = 'loading' | 'saved' | 'saving' | 'error';

export interface StoreLike {
  getState(): WorkspaceState;
  setState(patch: Partial<WorkspaceState>): void;
  subscribe(listener: () => void): () => void;
}

const preferencesOf = (s: PersistedState): RemotePreferences => ({
  chart: s.chart, multi: s.multi, theme: s.theme, chartTheme: s.chartTheme, removeLocked: s.removeLocked,
  favorites: s.favorites, magnet: s.magnet, favoriteTools: s.favoriteTools, favoriteBar: s.favoriteBar, favoriteDock: s.favoriteDock, analyst: s.analyst, replaySessions: s.replaySessions,
  cursor: s.cursor, toolStyles: s.toolStyles, stayInDrawing: s.stayInDrawing, lockDrawings: s.lockDrawings,
  animations: s.animations, drawingTemplates: s.drawingTemplates, activeLayoutId: s.activeLayoutId, activeWatchlist: s.activeWatchlist,
  watchColumns: s.watchColumns, collapsedSections: s.collapsedSections, panels: s.panels, practice: s.practice, watchlistOrder: s.watchlists.map((w) => w.name),
});

const PREFERENCE_KEYS = [
  'chart', 'multi', 'theme', 'chartTheme', 'removeLocked', 'favorites', 'magnet', 'favoriteTools', 'favoriteBar', 'favoriteDock', 'analyst', 'replaySessions', 'cursor', 'toolStyles',
  'stayInDrawing', 'lockDrawings', 'animations', 'drawingTemplates',
  'activeLayoutId', 'activeWatchlist',
  'watchColumns', 'collapsedSections', 'panels', 'practice',
] as const;

/** Preferences hold the order of the watchlists, not their contents. */
const listNames = (s: PersistedState) => JSON.stringify(s.watchlists.map((w) => w.name));

/** The writes needed to bring the remote copy from `saved` to `next`. */
export function planWrites(
  saved: PersistedState | null, next: PersistedState, repo: Repository, documents = true,
): Array<() => Promise<void>> {
  const writes: Array<() => Promise<void>> = [];
  if (!saved || PREFERENCE_KEYS.some((k) => saved[k] !== next[k]) || listNames(saved) !== listNames(next)) {
    writes.push(() => repo.savePreferences(preferencesOf(next)));
  }
  const lists = new Map((saved?.watchlists ?? []).map((w) => [w.name, w]));
  // Deletes run first so a rename never trips the plan limit.
  for (const name of lists.keys()) {
    if (!next.watchlists.some((w) => w.name === name)) writes.push(() => repo.deleteWatchlist(name));
  }
  for (const list of next.watchlists) {
    if (lists.get(list.name) !== list) writes.push(() => repo.saveWatchlist(list));
  }
  if (documents) {
    for (const [kind, key] of Object.entries(DOCUMENT_KEYS) as Array<[DocumentKind, (typeof DOCUMENT_KEYS)[DocumentKind]]>) {
      if (saved ? saved[key] !== next[key] : next[key].length) writes.push(() => repo.saveDocument(kind, next[key]));
    }
  }
  // New and changed rows are written before any row is deleted.
  const symbols = new Set([...Object.keys(next.drawings), ...Object.keys(saved?.drawings ?? {})]);
  for (const symbol of symbols) {
    if (saved?.drawings[symbol] === next.drawings[symbol]) continue;
    writes.push(() => repo.saveDrawings(symbol, next.drawings[symbol] ?? []));
  }
  const before = new Map((saved?.layouts ?? []).map((l) => [l.id, l]));
  // Deletes run first so a replacement never trips the plan limit.
  for (const id of before.keys()) {
    if (!next.layouts.some((l) => l.id === id)) writes.push(() => repo.deleteLayout(id));
  }
  for (const layout of next.layouts) {
    if (before.get(layout.id) !== layout) writes.push(() => repo.saveLayout(layout));
  }
  return writes;
}

/**
 * Drawing rows saved under an earlier symbol name (e.g. "XAUUSD") are shown to
 * the first write as still stored, so they move to the new name and cannot
 * bring deleted drawings back at the next sign-in.
 */
function renamedDrawings(loaded: PersistedState, remote: Record<string, Drawing[]>): PersistedState {
  const drawings = { ...loaded.drawings };
  for (const [key, objects] of Object.entries(remote)) {
    const current = findSymbol(key)?.id;
    if (!current || current === key) continue;
    delete drawings[current];
    drawings[key] = objects;
  }
  return { ...loaded, drawings };
}

/**
 * Mirrors the workspace to the signed-in user's database rows. The remote copy
 * wins at sign-in; guest data seeds an empty account. Later conflicts between
 * devices resolve as last write wins. Nothing is written if loading fails.
 */
export async function startSync(
  store: StoreLike,
  repo: Repository,
  userId: string,
  onStatus: (status: SyncStatus, message?: string) => void,
  delay = 800,
) {
  onStatus('loading');
  let remote: RemoteState;
  try {
    remote = await repo.load();
  } catch (error) {
    onStatus('error', error instanceof Error ? error.message : 'Could not load your saved data');
    return null;
  }

  const local = pickPersisted(store.getState());
  const empty =
    !remote.preferences && !remote.watchlists && !remote.layouts.length && !Object.keys(remote.drawings).length &&
    !Object.values(remote.documents ?? {}).some((d) => d.length);
  const documents = remote.documents !== null;
  const adoptLocal = empty && (local.ownerId === null || local.ownerId === userId);

  let saved: PersistedState | null = null;
  if (adoptLocal) {
    store.setState({ ownerId: userId, limits: remote.limits });
  } else {
    const base = defaultPersisted();
    const order = remote.preferences?.watchlistOrder ?? [];
    const rank = (name: string) => (order.includes(name) ? order.indexOf(name) : order.length);
    // Without the document table, this browser keeps its own copies.
    const own = local.ownerId === userId ? local : base;
    const stored = Object.fromEntries(
      (Object.entries(DOCUMENT_KEYS) as Array<[DocumentKind, (typeof DOCUMENT_KEYS)[DocumentKind]]>)
        .map(([kind, key]) => [key, documents ? (remote.documents![kind] ?? []) : own[key]]),
    );
    const next = sanitizePersisted({
      ...base,
      ...(remote.preferences ?? {}),
      ...stored,
      watchlists: remote.watchlists ? [...remote.watchlists].sort((a, b) => rank(a.name) - rank(b.name)) : base.watchlists,
      drawings: remote.drawings,
      layouts: remote.layouts,
      ownerId: userId,
    });
    store.setState({ ...next, limits: remote.limits, past: [], future: [], selectedDrawing: null, tool: null });
    saved = renamedDrawings(pickPersisted(store.getState()), remote.drawings);
  }

  let timer: ReturnType<typeof setTimeout> | null = null;
  let running: Promise<void> | null = null;
  let stopped = false;

  const run = async () => {
    const next = pickPersisted(store.getState());
    const writes = planWrites(saved, next, repo, documents);
    const note = documents ? undefined : 'Run supabase/migrations/0002_workspace_documents.sql to sync alerts, journal and scripts.';
    if (!writes.length) return onStatus('saved', note);
    onStatus('saving');
    try {
      for (const write of writes) await write();
      saved = next;
      onStatus('saved', note);
    } catch (error) {
      onStatus('error', error instanceof Error ? error.message : 'Could not save');
      if (!stopped) schedule(10_000);
    }
  };

  /** Runs saves one at a time so an older write cannot overtake a newer one. */
  const flush = (): Promise<void> => {
    if (timer) clearTimeout(timer);
    timer = null;
    running = (running ?? Promise.resolve()).then(run);
    return running;
  };

  const schedule = (ms: number) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void flush(), ms);
  };

  const unsubscribe = store.subscribe(() => {
    if (!stopped) schedule(delay);
  });
  await flush();

  return {
    flush,
    async stop() {
      stopped = true;
      unsubscribe();
      await flush();
    },
  };
}
