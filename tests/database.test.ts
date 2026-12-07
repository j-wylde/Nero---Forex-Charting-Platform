/**
 * Runs the real migrations in an in-process Postgres (PGlite) with a minimal
 * stand-in for Supabase's auth and storage schemas, then checks access rules.
 * It does not exercise a hosted Supabase project.
 */
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';

const A = '11111111-1111-1111-1111-111111111111';
const B = '22222222-2222-2222-2222-222222222222';
const db = new PGlite();

const STUB = `
create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id serial primary key, bucket_id text, name text);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as
  $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
grant usage on schema auth, storage, public to anon, authenticated;
grant select, insert, update, delete on storage.objects to authenticated;
grant usage on all sequences in schema storage to authenticated;
`;

async function as<T>(user: string | null, sql: string, params: unknown[] = []): Promise<T[]> {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [user ?? '']);
  await db.exec(`set role ${user ? 'authenticated' : 'anon'}`);
  try {
    return (await db.query<T>(sql, params)).rows;
  } finally {
    await db.exec('reset role');
  }
}

const layout = (user: string, owner: string, id = crypto.randomUUID()) =>
  as(user, `insert into chart_layouts (id, user_id, name, document) values ($1, $2, 'L', '{}')
            on conflict (id) do update set name = excluded.name`, [id, owner]);

beforeAll(async () => {
  await db.exec(STUB);
  await db.exec(readFileSync('supabase/migrations/0001_foundation.sql', 'utf8'));
  await db.exec(readFileSync('supabase/migrations/0002_workspace_documents.sql', 'utf8'));
  await db.exec(readFileSync('supabase/migrations/0003_broker_symbols.sql', 'utf8'));
  await db.exec(readFileSync('supabase/migrations/0004_watchlist_sections.sql', 'utf8'));
  await db.exec(readFileSync('supabase/migrations/0005_security_hardening.sql', 'utf8'));
  await db.query(`insert into auth.users (id, email) values ($1, 'ada@example.com'), ($2, 'bo@example.com')`, [A, B]);
});

describe('database migration', () => {
  it('creates a profile for each new user', async () => {
    const rows = await as<{ display_name: string; plan_id: string }>(A, 'select display_name, plan_id from profiles');
    expect(rows).toEqual([{ display_name: 'ada', plan_id: 'free' }]);
  });

  it('enables row level security on every public table', async () => {
    const { rows } = await db.query<{ relname: string }>(
      `select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity`);
    expect(rows).toEqual([]);
  });

  it('lets users change their name but never their plan', async () => {
    await as(A, `update profiles set display_name = 'Ada L' where id = $1`, [A]);
    await expect(as(A, `update profiles set plan_id = 'premium' where id = $1`, [A])).rejects.toThrow(/permission denied/);
  });

  it('isolates every user table', async () => {
    await layout(A, A);
    await as(A, `insert into user_preferences (user_id, data) values ($1, '{}')`, [A]);
    await as(A, `insert into watchlists (user_id, name, symbols) values ($1, 'Main', '{EURUSD}')`, [A]);
    await as(A, `insert into drawings (user_id, symbol, objects) values ($1, 'XAUUSD', '[]')`, [A]);
    for (const table of ['chart_layouts', 'user_preferences', 'watchlists', 'drawings']) {
      expect(await as(B, `select * from ${table}`), table).toEqual([]);
      await as(B, `delete from ${table}`);
      expect(await as(A, `select * from ${table}`), table).toHaveLength(1);
      await expect(as(null, `select * from ${table}`), table).rejects.toThrow(/permission denied/);
    }
  });

  it('blocks writing rows for someone else', async () => {
    await expect(layout(B, A)).rejects.toThrow(/row-level security|row level security/);
    await expect(as(B, `insert into drawings (user_id, symbol, objects) values ($1, 'EURUSD', '[]')`, [A])).rejects.toThrow(/row-level security/);
  });

  it('cannot take over another user’s layout by id', async () => {
    const id = crypto.randomUUID();
    await layout(A, A, id);
    await expect(layout(B, B, id)).rejects.toThrow();
  });

  it('enforces plan limits in the database, while allowing updates at the limit', async () => {
    await db.exec(`update plan_limits set value = 2 where plan_id = 'free' and key = 'saved_layouts'`);
    const first = crypto.randomUUID();
    await layout(B, B, first);
    await layout(B, B);
    await expect(layout(B, B)).rejects.toThrow(/Plan limit reached: saved_layouts/);
    await layout(B, B, first);
    await db.exec(`update profiles set plan_id = 'premium' where id = '${B}'`);
    await layout(B, B);
  });

  it('limits watchlists and their size', async () => {
    await db.exec(`update plan_limits set value = 2 where plan_id = 'free' and key = 'watchlist_symbols'`);
    await db.exec(`update plan_limits set value = 1 where plan_id = 'free' and key = 'watchlists'`);
    const upsert = (symbols: string, name = 'Main') => as(A,
      `insert into watchlists (user_id, name, symbols) values ($1, $2, $3) on conflict (user_id, name) do update set symbols = excluded.symbols`,
      [A, name, symbols]);
    await upsert('{EURUSD,XAUUSD}');
    await expect(upsert('{A,B,C}')).rejects.toThrow(/watchlist_symbols/);
    await expect(upsert('{A}', 'Second')).rejects.toThrow(/Plan limit reached: watchlists/);
    // Section headings are not symbols, but cannot pile up without bound.
    await upsert('{"###Majors",EURUSD,"###Metals",XAUUSD}');
    await expect(upsert(`{${Array.from({ length: 41 }, (_, i) => `###S${i}`).join(',')}}`)).rejects.toThrow(/watchlist_sections/);
  });

  it('rejects oversized or malformed documents', async () => {
    await expect(as(A, `insert into drawings (user_id, symbol, objects) values ($1, 'EURUSD', '{}')`, [A])).rejects.toThrow(/check constraint/);
    await expect(as(A, `insert into drawings (user_id, symbol, objects) values ($1, 'bad symbol', '[]')`, [A])).rejects.toThrow(/check constraint/);
  });

  it('accepts drawings saved under a broker’s symbol, old or new', async () => {
    const save = (symbol: string) => as(B, `insert into drawings (user_id, symbol, objects) values ($1, $2, '[]')`, [B, symbol]);
    for (const symbol of ['DERIV:XAUUSD', 'CAPITAL:OIL_CRUDE', 'BINANCE:BTCUSD', 'GBPUSD']) await save(symbol);
    for (const symbol of ['deriv:xauusd', 'DERIV:', 'DERIV:XAU USD', "DERIV:X';--"]) {
      await expect(save(symbol), symbol).rejects.toThrow(/check constraint/);
    }
  });

  it('keeps alerts, journal and scripts private and well formed', async () => {
    const save = (user: string, owner: string, kind: string, data: string) => as(user,
      `insert into user_documents (user_id, kind, data) values ($1, $2, $3)
       on conflict (user_id, kind) do update set data = excluded.data`, [owner, kind, data]);
    for (const kind of ['alerts', 'alert_log', 'journal', 'scripts']) await save(A, A, kind, '[]');
    await save(A, A, 'journal', '[{"id":"1"}]');
    expect(await as(A, 'select * from user_documents')).toHaveLength(4);
    expect(await as(B, 'select * from user_documents')).toEqual([]);
    await as(B, 'delete from user_documents');
    expect(await as(A, 'select * from user_documents')).toHaveLength(4);
    await expect(save(B, A, 'journal', '[]')).rejects.toThrow(/row-level security/);
    await expect(save(A, A, 'journal', '{}')).rejects.toThrow(/check constraint/);
    await expect(save(A, A, 'secrets', '[]')).rejects.toThrow(/check constraint/);
    await expect(as(null, 'select * from user_documents')).rejects.toThrow(/permission denied/);
  });

  it('adds limits for the new features to every plan', async () => {
    const { rows } = await db.query<{ n: number }>(
      `select count(*)::int as n from plan_limits where key in ('charts_per_layout', 'alerts', 'scripts')`);
    expect(rows[0].n).toBe(9);
  });

  it('restricts avatar uploads to the owner’s folder', async () => {
    await as(A, `insert into storage.objects (bucket_id, name) values ('avatars', $1)`, [`${A}/avatar.png`]);
    await expect(as(B, `insert into storage.objects (bucket_id, name) values ('avatars', $1)`, [`${A}/x.png`])).rejects.toThrow(/row-level security/);
  });

  it('accepts only https profile picture addresses', async () => {
    const set = (url: string | null) => as(A, `update profiles set avatar_url = $1 where id = $2`, [url, A]);
    await set('https://project.supabase.co/storage/v1/object/public/avatars/a/avatar.png?v=1');
    await set(null);
    for (const bad of ['javascript:alert(1)', 'http://example.com/a.png', 'data:image/png;base64,AAAA', 'https://x.com/a b.png', 'https://x.com/"onerror=']) {
      await expect(set(bad), bad).rejects.toThrow(/check constraint/);
    }
  });

  it('enforces the alert and script limits in the database', async () => {
    const save = (kind: string, data: string) => as(A,
      `insert into user_documents (user_id, kind, data) values ($1, $2, $3)
       on conflict (user_id, kind) do update set data = excluded.data`, [A, kind, data]);
    const items = (n: number) => JSON.stringify(Array.from({ length: n }, (_, i) => ({ id: i })));
    await db.exec(`update plan_limits set value = 3 where plan_id = 'free' and key in ('alerts', 'scripts')`);
    await save('alerts', items(3));
    await expect(save('alerts', items(4))).rejects.toThrow(/Plan limit reached: alerts/);
    await expect(save('scripts', items(4))).rejects.toThrow(/Plan limit reached: scripts/);
    await save('journal', items(50)); // other documents are not limited here
    await db.exec(`update plan_limits set value = null where plan_id = 'free' and key = 'alerts'`);
    await save('alerts', items(500));
  });
});
