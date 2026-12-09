import { isScript, MAX_SCRIPTS, type Script } from '@/lib/script/model';
import { uid } from '@/lib/uid';
import { pickPersisted, sanitizePersisted, type PersistedState } from '@/store/workspace';

const APP = 'forexcharts';
export const MAX_BACKUP_BYTES = 8 * 1024 * 1024;

export type ParsedBackup =
  | { kind: 'workspace'; state: PersistedState }
  | { kind: 'scripts'; scripts: Script[] }
  | { error: string };

/** The whole workspace as a file the user keeps. The account link is not part of it. */
export function workspaceBackup(state: PersistedState, now = Date.now()): string {
  const data = { ...pickPersisted(state), ownerId: null };
  return JSON.stringify({ app: APP, kind: 'workspace', format: 1, exportedAt: new Date(now).toISOString(), data }, null, 2);
}

export function scriptsBackup(scripts: Script[], now = Date.now()): string {
  return JSON.stringify({ app: APP, kind: 'scripts', format: 1, exportedAt: new Date(now).toISOString(), scripts }, null, 2);
}

/** Reads a backup file. Everything goes through the same checks as saved data. */
export function parseBackup(text: string): ParsedBackup {
  if (text.length > MAX_BACKUP_BYTES) return { error: 'This file is too large to be a backup.' };
  let file: { app?: unknown; kind?: unknown; format?: unknown; data?: unknown; scripts?: unknown };
  try { file = JSON.parse(text); } catch { return { error: 'This is not a backup file (it is not valid JSON).' }; }
  if (!file || typeof file !== 'object' || file.app !== APP) return { error: 'This file was not exported from this app.' };
  if (file.format !== 1) return { error: 'This backup comes from a newer version of the app.' };
  if (file.kind === 'workspace') {
    if (!file.data || typeof file.data !== 'object') return { error: 'The backup has no workspace data.' };
    return { kind: 'workspace', state: { ...sanitizePersisted(file.data as Parameters<typeof sanitizePersisted>[0]), ownerId: null } };
  }
  if (file.kind === 'scripts') {
    if (!Array.isArray(file.scripts)) return { error: 'The backup has no scripts.' };
    return { kind: 'scripts', scripts: file.scripts.filter(isScript) };
  }
  return { error: 'Unknown backup type.' };
}

/**
 * Adds imported scripts to the saved ones. A script that is already saved unchanged is skipped;
 * one with the same id but a different source arrives as a copy, so nothing is overwritten.
 */
export function mergeScripts(existing: Script[], incoming: Script[]): { scripts: Script[]; added: number; skipped: number } {
  const merged = [...existing];
  let added = 0;
  let skipped = 0;
  for (const script of incoming) {
    const same = merged.find((s) => s.id === script.id);
    if (same?.source === script.source) { skipped += 1; continue; }
    if (merged.length >= MAX_SCRIPTS) { skipped += 1; continue; }
    merged.push(same ? { ...script, id: uid(), name: `${script.name} (imported)`.slice(0, 80) } : script);
    added += 1;
  }
  return { scripts: merged, added, skipped };
}
