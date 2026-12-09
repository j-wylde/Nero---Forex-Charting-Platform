import { describe, expect, it } from 'vitest';
import { mergeScripts, parseBackup, scriptsBackup, workspaceBackup } from '@/lib/persistence/backup';
import { GUEST_BACKUP_KEY, keepGuestWorkspace, takeGuestWorkspace, type KeyValueStorage } from '@/lib/persistence/guestBackup';
import type { Script } from '@/lib/script/model';
import { defaultPersisted } from '@/store/workspace';

const script = (id: string, source = 'plot(close)'): Script => ({ id, name: `S ${id}`, source, updatedAt: 1, versions: [] });
const memory = (): KeyValueStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
};

describe('workspace backup file', () => {
  it('round-trips scripts, watchlists and drawings and drops the account link', () => {
    const state = { ...defaultPersisted(), ownerId: 'user-a', scripts: [script('1')], watchlists: [{ name: 'Mine', symbols: ['DERIV:XAUUSD'] }] };
    const parsed = parseBackup(workspaceBackup(state));
    if (!('state' in parsed)) throw new Error('expected a workspace');
    expect(parsed.state.ownerId).toBeNull();
    expect(parsed.state.scripts.map((s) => s.id)).toEqual(['1']);
    expect(parsed.state.watchlists.map((w) => w.name)).toEqual(['Mine']);
  });
  it('refuses files that are not this app\'s backups', () => {
    expect(parseBackup('not json')).toEqual({ error: expect.stringContaining('not valid JSON') });
    expect(parseBackup('{"app":"other"}')).toEqual({ error: expect.stringContaining('not exported') });
    expect(parseBackup('{"app":"forexcharts","kind":"workspace","format":2}')).toEqual({ error: expect.stringContaining('newer') });
    expect(parseBackup('{"app":"forexcharts","kind":"workspace","format":1}')).toEqual({ error: expect.stringContaining('no workspace') });
    expect(parseBackup('x'.repeat(9 * 1024 * 1024))).toEqual({ error: expect.stringContaining('too large') });
  });
  it('keeps only valid scripts from a scripts file', () => {
    const text = JSON.stringify({ app: 'forexcharts', kind: 'scripts', format: 1, scripts: [script('1'), { id: 5 }] });
    expect(parseBackup(text)).toEqual({ kind: 'scripts', scripts: [script('1')] });
    expect(parseBackup(scriptsBackup([script('2')]))).toEqual({ kind: 'scripts', scripts: [script('2')] });
  });
});

describe('mergeScripts', () => {
  it('skips identical scripts and never overwrites a changed one', () => {
    const result = mergeScripts([script('1'), script('2', 'a')], [script('1'), script('2', 'b'), script('3')]);
    expect(result.skipped).toBe(1);
    expect(result.added).toBe(2);
    expect(result.scripts.find((s) => s.id === '2')?.source).toBe('a');
    expect(result.scripts.some((s) => s.name.endsWith('(imported)') && s.source === 'b')).toBe(true);
    expect(result.scripts.some((s) => s.id === '3')).toBe(true);
  });
});

describe('guest workspace kept across sign-in', () => {
  it('is set aside once and handed back once at sign-out', () => {
    const storage = memory();
    const guest = { ...defaultPersisted(), scripts: [script('mine')] };
    keepGuestWorkspace(storage, guest);
    keepGuestWorkspace(storage, { ...defaultPersisted(), scripts: [] });
    expect(takeGuestWorkspace(storage)?.scripts.map((s) => s.id)).toEqual(['mine']);
    expect(storage.data.has(GUEST_BACKUP_KEY)).toBe(false);
    expect(takeGuestWorkspace(storage)).toBeNull();
  });
  it('never keeps an account\'s data as the guest copy', () => {
    const storage = memory();
    keepGuestWorkspace(storage, { ...defaultPersisted(), ownerId: 'user-a', scripts: [script('x')] });
    expect(storage.data.size).toBe(0);
  });
  it('ignores a damaged copy', () => {
    const storage = memory();
    storage.setItem(GUEST_BACKUP_KEY, '{broken');
    expect(takeGuestWorkspace(storage)).toBeNull();
  });
});
