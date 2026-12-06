// 手元のPostgreSQLでSupabaseをまねる共通の道具（POC-10の test/db.mjs を本番の表に合わせたもの）。
// SQLの自動検証（run-sql.mjs）と、Playwrightの偽のクラウド（test/e2e/fake-cloud.ts）の両方が使う。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));
export const appRoot = path.resolve(here, '..', '..');
export const ADMIN_URL = process.env.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/postgres';
export const MOCK = fs.readFileSync(path.join(appRoot, 'supabase', 'mock.sql'), 'utf8');
export const SCHEMA = fs.readFileSync(path.join(appRoot, 'supabase', 'schema.sql'), 'utf8');

// O 持ち主、X 別のアカウント（未許可）、Y 別のアカウント（許可済み）
export const U = {
  O: '00000000-0000-4000-8000-00000000000a',
  X: '00000000-0000-4000-8000-00000000000b',
  Y: '00000000-0000-4000-8000-00000000000c',
};

// POC-09の許可リスト（本番のSQLはここから写す）。Oだけを入れておき、Yは本番の許可リストに直接足す
const POC09_LIST = `
create table if not exists public.poc09_allowed_users (
  user_id uuid primary key references auth.users (id) on delete cascade,
  note text,
  created_at timestamptz not null default now()
);`;

/** 新しいDBを作り、Supabaseのまね・POC-09の許可リスト・本番のSQLを読み込む */
export async function freshDb(name, schema = SCHEMA) {
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`drop database if exists ${name} with (force)`);
  await admin.query(`create database ${name}`);
  await admin.end();
  const url = new URL(ADMIN_URL);
  url.pathname = '/' + name;
  const db = new pg.Client({ connectionString: url.toString() });
  await db.connect();
  await db.query(MOCK);
  await db.query(
    `insert into auth.users (id, email) values ($1,'o@example.test'),($2,'x@example.test'),($3,'y@example.test')`,
    [U.O, U.X, U.Y],
  );
  await db.query(POC09_LIST);
  await db.query(`insert into public.poc09_allowed_users (user_id, note) values ($1,'owner')`, [U.O]);
  // 正しいSQLは2回実行する（SQL Editorで何度貼っても壊れないことを確かめる）
  if (schema === SCHEMA) await db.query(schema);
  await db.query(schema);
  await db.query(`insert into jpl_private.allowed_users (user_id, note) values ($1,'second allowed') on conflict do nothing`, [U.Y]);
  return { db, url: url.toString() };
}

export async function connect(url) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  return c;
}

/** Supabaseの役で1つの文を実行する（Data APIと同じやり方）。who：'O' | 'X' | 'Y' | 'N'（未ログイン）| uuid */
export async function as(db, who, sql, params = []) {
  const anon = who === 'N';
  const sub = U[who] || who;
  const claims = anon ? { role: 'anon' } : { role: 'authenticated', sub };
  try {
    await db.query('begin');
    await db.query(`set local role ${anon ? 'anon' : 'authenticated'}`);
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
    const r = await db.query(sql, params);
    await db.query('commit');
    return { ok: true, rowCount: r.rowCount, rows: r.rows };
  } catch (e) {
    await db.query('rollback').catch(() => {});
    return { ok: false, code: e.code, message: e.message };
  }
}

/** 関数の引数の名前（supabase.rpc() と同じく名前つきで呼ぶ） */
export const FN_ARGS = {
  jpl_push: ['p_op_id', 'p_id', 'p_base_rev', 'p_doc', 'p_device'],
  jpl_resolve: ['p_op_id', 'p_conflict_id', 'p_keep', 'p_base_rev', 'p_device'],
  jpl_pull: ['p_after', 'p_limit', 'p_selftest'],
  jpl_get: ['p_id'],
  jpl_whoami: [],
  jpl_selftest_cleanup: [],
};
const JSON_ARGS = new Set(['p_doc']);

export async function rpc(db, who, fn, args = {}) {
  const names = FN_ARGS[fn];
  if (!names) return { ok: false, code: 'PGRST202', message: 'unknown function ' + fn };
  const used = names.filter((n) => args[n] !== undefined && args[n] !== null);
  const params = used.map((n) => (JSON_ARGS.has(n) ? JSON.stringify(args[n]) : args[n]));
  const sql = `select public.${fn}(${used.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as r`;
  const r = await as(db, who, sql, params);
  return r.ok ? { ok: true, data: r.rows[0].r } : r;
}
