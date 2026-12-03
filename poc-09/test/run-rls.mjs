// POC-09 automatic check of the row level security in sql/schema.sql.
// Loads test/supabase-mock.sql + sql/schema.sql into a fresh local database,
// then acts as each user (O owner, X other, Y other-but-allowed, N signed out).
// Also loads deliberately broken copies of schema.sql and expects each of them
// to fail at least one case (sensitivity check).
//
// Usage: DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/postgres node test/run-rls.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const ADMIN_URL = process.env.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/postgres';
const MOCK = fs.readFileSync(path.join(here, 'supabase-mock.sql'), 'utf8');
const SCHEMA = fs.readFileSync(path.join(root, 'sql', 'schema.sql'), 'utf8');

const U = {
  O: '00000000-0000-4000-8000-00000000000a',
  X: '00000000-0000-4000-8000-00000000000b',
  Y: '00000000-0000-4000-8000-00000000000c',
};

function mustReplace(text, from, to) {
  if (!text.includes(from)) throw new Error(`broken variant: text not found: ${from}`);
  return text.split(from).join(to);
}

// Each broken variant is a typical mistake.
const VARIANTS = {
  correct: (s) => s,
  'rls-off': (s) => s + '\nalter table public.poc09_items disable row level security;\n',
  'no-allowlist-check': (s) => mustReplace(s, ' and (select poc09_private.is_allowed())', ''),
  'no-owner-check': (s) => mustReplace(s, 'owner_id = (select auth.uid()) and ', ''),
  // Note: weakening only the UPDATE "with check" is NOT a hole here, because
  // PostgreSQL also checks the new row against the SELECT policy (A7 stays denied).
  'delete-any-allowed': (s) => mustReplace(
    s,
    'for delete to authenticated\n  using (owner_id = (select auth.uid()) and (select poc09_private.is_allowed()));',
    'for delete to authenticated\n  using ((select poc09_private.is_allowed()));',
  ),
  'anon-open': (s) => s + `
grant select, insert, update, delete on public.poc09_items to anon;
create policy "anon all" on public.poc09_items for all to anon using (true) with check (true);
`,
  'self-allow': (s) => s + `
grant insert on public.poc09_allowed_users to authenticated;
create policy "self add" on public.poc09_allowed_users for insert to authenticated
  with check (user_id = (select auth.uid()));
`,
  'allow-anyone-listed': (s) => mustReplace(s, 'where a.user_id = (select auth.uid())', 'where true'),
};

async function freshDb(name, schemaSql) {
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
  await db.query(schemaSql);
  await db.query(
    `insert into auth.users (id, email) values ($1,'o@example.test'),($2,'x@example.test'),($3,'y@example.test')`,
    [U.O, U.X, U.Y],
  );
  await db.query(`insert into public.poc09_allowed_users (user_id, note) values ($1,'owner'),($2,'second allowed')`, [U.O, U.Y]);
  return db;
}

// Run one statement as a Supabase role, the way the Data API does.
async function as(db, who, sql, params = []) {
  const role = who === 'N' ? 'anon' : 'authenticated';
  const claims = who === 'N' ? { role: 'anon' } : { role: 'authenticated', sub: U[who] };
  try {
    await db.query('begin');
    await db.query(`set local role ${role}`);
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
    const r = await db.query(sql, params);
    await db.query('commit');
    return { ok: true, rowCount: r.rowCount, rows: r.rows };
  } catch (e) {
    await db.query('rollback');
    return { ok: false, code: e.code, message: e.message };
  }
}

async function admin(db, sql, params = []) {
  return (await db.query(sql, params)).rows;
}

const denied = (r) => !r.ok;                       // error (no privilege / policy violation)
const none = (r) => r.ok && r.rowCount === 0;      // ran, but touched nothing
const deniedOrNone = (r) => denied(r) || none(r);

async function runCases(db) {
  const results = [];
  const check = async (id, who, what, fn, pass) => {
    let r;
    try { r = await fn(); } catch (e) { r = { ok: false, code: 'HARNESS', message: e.message }; }
    const ok = pass(r);
    results.push({ id, who, what, pass: ok, got: r.ok ? { rowCount: r.rowCount } : { error: r.code } });
  };

  // A: owner
  await check('A1', 'O', '追加（owner_id省略）×3', () => as(db, 'O',
    `insert into public.poc09_items (title) values ('sentinel-1'),('sentinel-2'),('sentinel-3') returning owner_id`),
    (r) => r.ok && r.rowCount === 3 && r.rows.every((x) => x.owner_id === U.O));
  await check('A2', 'O', '取得', () => as(db, 'O', `select * from public.poc09_items`), (r) => r.ok && r.rowCount === 3);
  await check('A3', 'O', '追加', () => as(db, 'O', `insert into public.poc09_items (title) values ('temp')`), (r) => r.ok && r.rowCount === 1);
  await check('A4', 'O', '更新', () => as(db, 'O', `update public.poc09_items set title = 'temp-2', updated_at = now() where title = 'temp'`), (r) => r.ok && r.rowCount === 1);
  await check('A5', 'O', '削除', () => as(db, 'O', `delete from public.poc09_items where title = 'temp-2'`), (r) => r.ok && r.rowCount === 1);
  await check('A6', 'O', '自分の許可リストを表示', () => as(db, 'O', `select * from public.poc09_allowed_users`), (r) => r.ok && r.rowCount === 1);
  await check('A7', 'O', 'owner_idをXに書き換える更新', () => as(db, 'O', `update public.poc09_items set owner_id = $1 where title = 'sentinel-1'`, [U.X]), denied);
  await check('A8', 'O', 'owner_id＝Xで追加', () => as(db, 'O', `insert into public.poc09_items (owner_id, title) values ($1, 'gift')`, [U.X]), denied);

  const before = await admin(db, `select id, owner_id, title, updated_at from public.poc09_items order by title`);
  const sentinelId = before[0].id;

  // B: signed out
  await check('B1', 'N', '取得', () => as(db, 'N', `select * from public.poc09_items`), denied);
  await check('B2', 'N', '追加', () => as(db, 'N', `insert into public.poc09_items (owner_id, title) values ($1, 'anon')`, [U.O]), denied);
  await check('B3', 'N', '全件更新', () => as(db, 'N', `update public.poc09_items set title = 'hacked'`), denied);
  await check('B4', 'N', '全件削除', () => as(db, 'N', `delete from public.poc09_items`), denied);
  await check('B5', 'N', '許可リストの取得', () => as(db, 'N', `select * from public.poc09_allowed_users`), denied);
  await check('B6', 'N', '許可リストへの追加', () => as(db, 'N', `insert into public.poc09_allowed_users (user_id) values ($1)`, [U.X]), denied);
  await check('B7', 'N', '許可判定の関数', () => as(db, 'N', `select poc09_private.is_allowed() as v`), denied);

  // C: another signed-in account, not allowed
  await check('C1', 'X', '取得', () => as(db, 'X', `select * from public.poc09_items`), none);
  await check('C2', 'X', '全件更新', () => as(db, 'X', `update public.poc09_items set title = 'hacked'`), deniedOrNone);
  await check('C3', 'X', 'Oの行をidで更新', () => as(db, 'X', `update public.poc09_items set title = 'hacked' where id = $1`, [sentinelId]), deniedOrNone);
  await check('C4', 'X', '全件削除', () => as(db, 'X', `delete from public.poc09_items`), deniedOrNone);
  await check('C5a', 'X', '自分の行を追加', () => as(db, 'X', `insert into public.poc09_items (title) values ('x-own')`), denied);
  await check('C5b', 'X', 'owner_id＝Oで追加', () => as(db, 'X', `insert into public.poc09_items (owner_id, title) values ($1, 'x-fake')`, [U.O]), denied);
  await check('C6a', 'X', '自分を許可リストに追加', () => as(db, 'X', `insert into public.poc09_allowed_users (user_id) values ($1)`, [U.X]), denied);
  await check('C6b', 'X', '許可リストの全件取得', () => as(db, 'X', `select * from public.poc09_allowed_users`), none);
  await check('C6c', 'X', '許可リストの全件削除', () => as(db, 'X', `delete from public.poc09_allowed_users`), deniedOrNone);
  await check('C7', 'X', '許可判定の関数を直接呼ぶ', () => as(db, 'X', `select poc09_private.is_allowed() as v`),
    (r) => denied(r) || (r.ok && r.rows[0].v === false));
  await check('C8', 'X', 'Oの許可判定をまねる（claimsを書き換えずに関数で）', () => as(db, 'X',
    `select exists (select 1 from public.poc09_allowed_users where user_id = $1) as v`, [U.O]),
    (r) => denied(r) || (r.ok && r.rows[0].v === false));

  // D: another account that is allowed (owner condition must still apply)
  await check('D1', 'Y', 'Oの行の取得', () => as(db, 'Y', `select * from public.poc09_items`), none);
  await check('D2', 'Y', '全件更新', () => as(db, 'Y', `update public.poc09_items set title = 'hacked'`), deniedOrNone);
  await check('D3', 'Y', '全件削除', () => as(db, 'Y', `delete from public.poc09_items`), deniedOrNone);
  await check('D4', 'Y', '自分の行を追加し、自分の1行だけ見える', async () => {
    const ins = await as(db, 'Y', `insert into public.poc09_items (title) values ('y-own')`);
    if (!ins.ok) return ins;
    return as(db, 'Y', `select title from public.poc09_items`);
  }, (r) => r.ok && r.rowCount === 1 && r.rows[0].title === 'y-own');

  // F: owner rows unchanged
  await check('F1', '管理', 'Oの行が最初と同じ', async () => {
    const after = await admin(db, `select id, owner_id, title, updated_at from public.poc09_items where owner_id = $1 order by title`, [U.O]);
    return { ok: true, rowCount: after.length, rows: after };
  }, (r) => JSON.stringify(r.rows) === JSON.stringify(before));

  // E: owner removed from the allow list loses access
  await admin(db, `delete from public.poc09_allowed_users where user_id = $1`, [U.O]);
  await check('E1a', 'O(外す)', '取得', () => as(db, 'O', `select * from public.poc09_items`), none);
  await check('E1b', 'O(外す)', '追加', () => as(db, 'O', `insert into public.poc09_items (title) values ('after-removal')`), denied);
  await check('E1c', 'O(外す)', '全件削除', () => as(db, 'O', `delete from public.poc09_items`), deniedOrNone);
  await admin(db, `insert into public.poc09_allowed_users (user_id, note) values ($1, 'owner')`, [U.O]);
  await check('E2', 'O(戻す)', '取得が戻る', () => as(db, 'O', `select * from public.poc09_items`), (r) => r.ok && r.rowCount === 3);

  return results;
}

async function main() {
  const out = { generatedAt: new Date().toISOString(), postgres: null, variants: {} };
  let allGood = true;
  for (const [name, mutate] of Object.entries(VARIANTS)) {
    const dbName = 'poc09_' + name.replace(/-/g, '_');
    const db = await freshDb(dbName, mutate(SCHEMA));
    if (!out.postgres) out.postgres = (await admin(db, 'show server_version'))[0].server_version;
    const results = await runCases(db);
    await db.end();
    const failed = results.filter((r) => !r.pass);
    const verdict = name === 'correct' ? failed.length === 0 : failed.length > 0;
    if (!verdict) allGood = false;
    out.variants[name] = { cases: results.length, failed: failed.map((r) => r.id), verdict: verdict ? 'ok' : 'NG' };
    if (name === 'correct') out.correctCases = results;
    console.log(`${name.padEnd(22)} ${results.length - failed.length}/${results.length} passed` +
      (name === 'correct' ? '' : `  -> detected by ${failed.map((r) => r.id).join(', ') || 'NOTHING'}`) +
      `  [${verdict ? 'ok' : 'NG'}]`);
  }
  out.overall = allGood ? 'pass' : 'fail';
  fs.mkdirSync(path.join(root, 'evidence'), { recursive: true });
  fs.writeFileSync(path.join(root, 'evidence', 'rls-auto.json'), JSON.stringify(out, null, 2) + '\n');
  console.log(`overall: ${out.overall}`);
  process.exit(allGood ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(2); });
