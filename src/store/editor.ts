'use client';

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { BLANK_SCRIPT } from '@/lib/script/templates';
import { safeStorage } from './storage';

/** The script open in the editor, kept so unsaved work survives a reload. */
interface EditorState {
  /** Saved script being edited; null for one not saved yet. */
  scriptId: string | null;
  name: string;
  source: string;
  open(scriptId: string | null, name: string, source: string): void;
  edit(patch: { name?: string; source?: string }): void;
}

export const useEditor = create<EditorState>()(
  persist(
    (set) => ({
      scriptId: null,
      name: 'My script',
      source: BLANK_SCRIPT,
      open: (scriptId, name, source) => set({ scriptId, name, source }),
      edit: (patch) => set(patch),
    }),
    { name: 'forexcharts.editor', version: 1, storage: createJSONStorage(() => safeStorage) },
  ),
);
