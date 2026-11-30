import type { SupabaseClient } from '@supabase/supabase-js';
import type { Drawing } from '@/lib/drawings/model';
import { limitsFromRows } from '@/lib/entitlements';
import type { DocumentKind, RemotePreferences, Repository } from './sync';

function check<T extends { error: { message: string } | null }>(result: T): T {
  if (result.error) throw new Error(result.error.message);
  return result;
}

export function supabaseRepository(client: SupabaseClient, userId: string): Repository {
  return {
    async load() {
      const [profile, preferences, watchlists, drawings, layouts] = await Promise.all([
        client.from('profiles').select('plan_id').eq('id', userId).single(),
        client.from('user_preferences').select('data').eq('user_id', userId).maybeSingle(),
        client.from('watchlists').select('name, symbols').eq('user_id', userId),
        client.from('drawings').select('symbol, objects').eq('user_id', userId),
        client.from('chart_layouts').select('id, name, document, updated_at').eq('user_id', userId).order('updated_at', { ascending: false }),
      ]);
      [profile, preferences, watchlists, drawings, layouts].forEach(check);
      const documents = await client.from('user_documents').select('kind, data').eq('user_id', userId);
      // A missing table means migration 0002 has not run; anything else is a real failure.
      const missing = documents.error && ['42P01', 'PGRST205'].includes(documents.error.code);
      if (documents.error && !missing) throw new Error(documents.error.message);
      const limits = check(await client.from('plan_limits').select('key, value').eq('plan_id', profile.data!.plan_id));
      return {
        preferences: (preferences.data?.data as RemotePreferences | undefined) ?? null,
        watchlists: watchlists.data?.length ? watchlists.data.map((w) => ({ name: w.name, symbols: w.symbols })) : null,
        documents: missing
          ? null
          : Object.fromEntries((documents.data ?? []).map((d) => [d.kind as DocumentKind, d.data as unknown[]])),
        drawings: Object.fromEntries((drawings.data ?? []).map((d) => [d.symbol, d.objects as Drawing[]])),
        layouts: (layouts.data ?? []).map((l) => ({ id: l.id, name: l.name, document: l.document, updatedAt: Date.parse(l.updated_at) })),
        limits: limitsFromRows(limits.data ?? []),
      };
    },
    async savePreferences(data) {
      check(await client.from('user_preferences').upsert({ user_id: userId, data }));
    },
    async saveWatchlist({ name, symbols }) {
      check(await client.from('watchlists').upsert({ user_id: userId, name, symbols }, { onConflict: 'user_id,name' }));
    },
    async deleteWatchlist(name) {
      check(await client.from('watchlists').delete().eq('user_id', userId).eq('name', name));
    },
    async saveDocument(kind, data) {
      check(await client.from('user_documents').upsert({ user_id: userId, kind, data }));
    },
    async saveDrawings(symbol, objects) {
      if (!objects.length) {
        check(await client.from('drawings').delete().eq('user_id', userId).eq('symbol', symbol));
      } else {
        check(await client.from('drawings').upsert({ user_id: userId, symbol, objects }));
      }
    },
    async saveLayout(layout) {
      check(await client.from('chart_layouts').upsert({ id: layout.id, user_id: userId, name: layout.name, document: layout.document }));
    },
    async deleteLayout(id) {
      check(await client.from('chart_layouts').delete().eq('user_id', userId).eq('id', id));
    },
  };
}
