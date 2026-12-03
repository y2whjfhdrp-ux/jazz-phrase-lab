// Shared helpers: a fresh local PostgreSQL database that imitates Supabase
// (poc-09/test/supabase-mock.sql), with the POC-09 allow list and the POC-10 schema.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));
export const root = path.resolve(here, '..');
const repo = path.resolve(root, '..');
export const ADMIN_URL = process.env.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/postgres';
export const MOCK = fs.readFileSync(path.join(repo, 'poc-09', 'test', 'supabase-mock.sql'), 'utf8');
export const SCHEMA09 = fs.readFileSync(path.join(repo, 'poc-09', 'sql', 'schema.sql'), 'utf8');
export const SCHEMA10 = fs.readFileSync(path.join(root, 'sql', 'schema.sql'), 'utf8');

// O owner, X another account (not allowed), Y another account (allowed).
export const U = {
  O: '00000000-0000-4000-8000-00000000000a',
  X: '00000000-0000-4000-8000-00000000000b',
  Y: '00000000-0000-4000-8000-00000000000c',
};

export async function freshDb(name, schema10 = SCHEMA10) {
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
  await db.query(SCHEMA09);
  await db.query(schema10);
  await db.query(
    `insert into auth.users (id, email) values ($1,'o@example.test'),($2,'x@example.test'),($3,'y@example.test')`,
    [U.O, U.X, U.Y],
  );
  await db.query(`insert into public.poc09_allowed_users (user_id, note) values ($1,'owner'),($2,'second allowed')`, [U.O, U.Y]);
  return { db, url: url.toString() };
}

export async function connect(url) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  return c;
}

// Run one statement as a Supabase role, the way the Data API does.
// who: 'O' | 'X' | 'Y' | 'N' (signed out) | a raw uuid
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

// Call one of the POC-10 functions with named arguments, like supabase.rpc().
export const FN_ARGS = {
  poc10_push: ['p_op_id', 'p_id', 'p_base_version', 'p_title', 'p_body', 'p_deleted', 'p_device'],
  poc10_resolve: ['p_op_id', 'p_conflict_id', 'p_keep', 'p_base_version', 'p_device'],
  poc10_pull: ['p_after', 'p_limit'],
  poc10_usage: [],
};
export async function rpc(db, who, fn, args = {}) {
  const names = FN_ARGS[fn];
  if (!names) return { ok: false, code: '42883', message: 'unknown function ' + fn };
  const used = names.filter((n) => args[n] !== undefined);
  const params = used.map((n) => (n === 'p_body' ? JSON.stringify(args[n]) : args[n]));
  const sql = `select public.${fn}(${used.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as r`;
  const r = await as(db, who, sql, params);
  return r.ok ? { ok: true, data: r.rows[0].r } : r;
}
