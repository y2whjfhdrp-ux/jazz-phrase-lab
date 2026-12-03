// POC-10 automatic check of sql/schema.sql (spec 4.1, D1-D9 + sensitivity).
// Usage: DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/postgres node test/run-sql.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { freshDb, connect, as, rpc, U, SCHEMA10, root } from './db.mjs';

const uuid = () => crypto.randomUUID();

function mustReplace(text, from, to) {
  if (!text.includes(from)) throw new Error(`broken variant: text not found: ${from.slice(0, 80)}`);
  return text.split(from).join(to);
}

// Typical mistakes. Each must be caught by at least one case.
const VARIANTS = {
  correct: (s) => s,
  'no-version-check': (s) => mustReplace(s, 'elsif has_cur and cur.version = p_base_version then', 'elsif has_cur then'),
  'no-op-replay': (s) => mustReplace(s, 'if prev is not null then\n    if not has_cur then', 'if false then\n    if not has_cur then'),
  'no-owner-check-in-push': (s) => mustReplace(s, 'if has_cur and cur.owner_id <> uid then', 'if false then'),
  'direct-writes-allowed': (s) => s + '\ngrant insert, update, delete on table public.poc10_phrases to authenticated;\n' +
    'create policy "owner write" on public.poc10_phrases for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));\n',
  'no-allowlist-check': (s) => mustReplace(s, 'if uid is null or not poc09_private.is_allowed() then', 'if uid is null then'),
  'pull-without-rls': (s) => mustReplace(s, 'security invoker', 'security definer'),
  'resolve-any-owner': (s) => mustReplace(s, 'where x.id = p_conflict_id and x.owner_id = uid for update', 'where x.id = p_conflict_id for update'),
};

const body = (n, extra = {}) => ({ kind: 'test', notes: n, ...extra });

async function runCases(db, url) {
  const results = [];
  const check = async (id, what, fn, pass) => {
    let r;
    try { r = await fn(); } catch (e) { r = { ok: false, code: 'HARNESS', message: e.message }; }
    let ok = false;
    try { ok = !!pass(r); } catch (e) { ok = false; }
    results.push({ id, what, pass: ok, got: r && r.ok ? (r.data ?? { rowCount: r.rowCount }) : { error: r && (r.code || r.message) } });
  };
  const admin = async (sql, params = []) => (await db.query(sql, params)).rows;

  // D1: owner new / update / delete
  const p1 = uuid();
  let seqs = [];
  await check('D1a', '新規（版0から）', () => rpc(db, 'O', 'poc10_push', { p_op_id: uuid(), p_id: p1, p_base_version: 0, p_title: 'A', p_body: body(1), p_device: 'pc' }),
    (r) => { seqs.push(r.data.seq); return r.ok && r.data.status === 'applied' && r.data.version === 1; });
  await check('D1b', '更新（版1から）', () => rpc(db, 'O', 'poc10_push', { p_op_id: uuid(), p_id: p1, p_base_version: 1, p_title: 'A2', p_body: body(2), p_device: 'pc' }),
    (r) => { seqs.push(r.data.seq); return r.ok && r.data.status === 'applied' && r.data.version === 2 && seqs[1] > seqs[0]; });
  await check('D1c', '削除（版2から）', () => rpc(db, 'O', 'poc10_push', { p_op_id: uuid(), p_id: p1, p_base_version: 2, p_title: 'A2', p_body: body(2), p_deleted: true, p_device: 'pc' }),
    (r) => r.ok && r.data.status === 'applied' && r.data.version === 3);
  await check('D1d', '行は1つ、版3、削除の印、中身は残る', async () => ({ ok: true, data: await admin('select version, deleted, body, owner_id from public.poc10_phrases where id = $1', [p1]) }),
    (r) => r.data.length === 1 && r.data[0].version === 3 && r.data[0].deleted === true && r.data[0].body.notes === 2 && r.data[0].owner_id === U.O);

  // D2: stale base -> conflict, current unchanged
  const p2 = uuid();
  await rpc(db, 'O', 'poc10_push', { p_op_id: uuid(), p_id: p2, p_base_version: 0, p_title: 'B', p_body: body(10), p_device: 'pc' });
  await rpc(db, 'O', 'poc10_push', { p_op_id: uuid(), p_id: p2, p_base_version: 1, p_title: 'B-pc', p_body: body(11), p_device: 'pc' });
  const opC = uuid();
  await check('D2a', '古い版（1）をもとに送る→競合', () => rpc(db, 'O', 'poc10_push', { p_op_id: opC, p_id: p2, p_base_version: 1, p_title: 'B-ipad', p_body: body(12), p_device: 'ipad' }),
    (r) => r.ok && r.data.status === 'conflict' && r.data.conflict_id === opC && r.data.version === 2);
  await check('D2b', '正本は変わらない', async () => ({ ok: true, data: await admin('select version, title, body from public.poc10_phrases where id = $1', [p2]) }),
    (r) => r.data[0].version === 2 && r.data[0].title === 'B-pc' && r.data[0].body.notes === 11);
  await check('D2c', '競合の版は送った中身と同じ', async () => ({ ok: true, data: await admin('select * from public.poc10_conflicts where phrase_id = $1', [p2]) }),
    (r) => r.data.length === 1 && r.data[0].title === 'B-ipad' && r.data[0].body.notes === 12 && r.data[0].base_version === 1 && r.data[0].server_version === 2 && !r.data[0].resolved);
  await check('D2d', '既にあるIDに版0で送る→競合（上書きしない）', () => rpc(db, 'O', 'poc10_push', { p_op_id: uuid(), p_id: p2, p_base_version: 0, p_title: 'dup', p_body: body(13) }),
    (r) => r.ok && r.data.status === 'conflict');

  // D3: resend with the same op id
  const p3 = uuid();
  const op3 = uuid();
  const first = await rpc(db, 'O', 'poc10_push', { p_op_id: op3, p_id: p3, p_base_version: 0, p_title: 'C', p_body: body(20) });
  await check('D3a', '成功の後に同じ送信番号で再送', () => rpc(db, 'O', 'poc10_push', { p_op_id: op3, p_id: p3, p_base_version: 0, p_title: 'C', p_body: body(20) }),
    (r) => r.ok && r.data.status === 'applied' && r.data.version === 1 && r.data.seq === first.data.seq && r.data.replay === true);
  await check('D3b', '再送しても行1つ・版1・競合0', async () => ({ ok: true, data: {
    rows: (await admin('select version from public.poc10_phrases where id = $1', [p3])),
    conflicts: (await admin('select count(*)::int n from public.poc10_conflicts where phrase_id = $1', [p3]))[0].n } }),
    (r) => r.data.rows.length === 1 && r.data.rows[0].version === 1 && r.data.conflicts === 0);
  await rpc(db, 'O', 'poc10_push', { p_op_id: uuid(), p_id: p3, p_base_version: 1, p_title: 'C2', p_body: body(21) });
  await check('D3c', '他の更新の後でも、古い送信番号の再送は前の答え（自分と競合しない）', () => rpc(db, 'O', 'poc10_push', { p_op_id: op3, p_id: p3, p_base_version: 0, p_title: 'C', p_body: body(20) }),
    (r) => r.ok && r.data.status === 'applied' && r.data.replay === true);
  await check('D3d', '競合の後に同じ送信番号で再送→同じ競合、増えない', async () => {
    const r = await rpc(db, 'O', 'poc10_push', { p_op_id: opC, p_id: p2, p_base_version: 1, p_title: 'B-ipad', p_body: body(12), p_device: 'ipad' });
    const n = (await admin('select count(*)::int n from public.poc10_conflicts where phrase_id = $1', [p2]))[0].n;
    return { ok: r.ok, data: { ...r.data, n } };
  }, (r) => r.ok && r.data.status === 'conflict' && r.data.conflict_id === opC && r.data.n === 2 /* D2a + D2d */);
  await check('D3e', '別の人の送信番号を使う→拒否', () => rpc(db, 'Y', 'poc10_push', { p_op_id: op3, p_id: uuid(), p_base_version: 0, p_title: 'y', p_body: body(1) }),
    (r) => !r.ok);

  // D4: two connections, same base, at the same time (20 rounds)
  {
    const c1 = await connect(url);
    const c2 = await connect(url);
    const p4 = uuid();
    await rpc(db, 'O', 'poc10_push', { p_op_id: uuid(), p_id: p4, p_base_version: 0, p_title: 'race', p_body: body(0) });
    let good = 0;
    const detail = [];
    for (let i = 0; i < 20; i++) {
      const v = (await admin('select version from public.poc10_phrases where id = $1', [p4]))[0].version;
      const [a, b] = await Promise.all([
        rpc(c1, 'O', 'poc10_push', { p_op_id: uuid(), p_id: p4, p_base_version: v, p_title: 'pc' + i, p_body: body(i, { by: 'pc' }) }),
        rpc(c2, 'O', 'poc10_push', { p_op_id: uuid(), p_id: p4, p_base_version: v, p_title: 'ipad' + i, p_body: body(i, { by: 'ipad' }) }),
      ]);
      const st = [a.data && a.data.status, b.data && b.data.status].sort().join('+');
      if (st === 'applied+conflict') good++;
      detail.push(st);
    }
    await c1.end();
    await c2.end();
    await check('D4', '同時に送る20回、毎回1つ採用・1つ競合', async () => ({ ok: true, data: { good, detail: [...new Set(detail)] } }), (r) => r.data.good === 20);
  }

  // D5: pull
  await check('D5a', '取り込み（0より後）：本人の分だけ、通し番号の順', () => rpc(db, 'O', 'poc10_pull', { p_after: 0, p_limit: 500 }),
    (r) => {
      const ps = r.data.phrases;
      const sorted = ps.every((x, i) => i === 0 || x.change_seq > ps[i - 1].change_seq);
      return r.ok && ps.length === 4 && sorted && ps.every((x) => !('owner_id' in x)) && r.data.conflicts.length >= 2 + 20 && r.data.cursor > 0;
    });
  await check('D5b', '取り込み（途中から）：指定より後だけ', async () => {
    const all = (await rpc(db, 'O', 'poc10_pull', { p_after: 0, p_limit: 500 })).data;
    const mid = all.phrases[1].change_seq;
    const r = await rpc(db, 'O', 'poc10_pull', { p_after: mid, p_limit: 500 });
    return { ok: r.ok, data: { mid, got: r.data.phrases.map((x) => x.change_seq).concat(r.data.conflicts.map((x) => x.change_seq)) } };
  }, (r) => r.ok && r.data.got.length > 0 && r.data.got.every((s) => s > r.data.mid));
  await check('D5c', '取り込みを3件ずつに分けても、全部そろう', async () => {
    let cursor = 0; const seen = []; let guard = 0;
    for (;;) {
      const r = await rpc(db, 'O', 'poc10_pull', { p_after: cursor, p_limit: 3 });
      if (!r.ok) return r;
      seen.push(...r.data.phrases.map((x) => 'p' + x.change_seq), ...r.data.conflicts.map((x) => 'c' + x.change_seq));
      cursor = r.data.cursor;
      if (!r.data.more || ++guard > 100) break;
    }
    const all = (await rpc(db, 'O', 'poc10_pull', { p_after: 0, p_limit: 500 })).data;
    return { ok: true, data: { n: seen.length, total: all.phrases.length + all.conflicts.length, uniq: new Set(seen).size } };
  }, (r) => r.ok && r.data.n === r.data.total && r.data.uniq === r.data.n);

  // D6: resolve
  const conflict = ((await admin('select id from public.poc10_conflicts where phrase_id = $1 and title = $2', [p2, 'B-ipad']))[0] || { id: crypto.randomUUID() }).id;
  await check('D6a', '別アカウント（許可済み）は他人の競合を片付けられない', () => rpc(db, 'Y', 'poc10_resolve', { p_op_id: uuid(), p_conflict_id: conflict, p_keep: 'conflict', p_base_version: 2 }),
    (r) => !r.ok);
  await check('D6b', '版が変わっていたら採用しない（stale）', () => rpc(db, 'O', 'poc10_resolve', { p_op_id: uuid(), p_conflict_id: conflict, p_keep: 'conflict', p_base_version: 1 }),
    (r) => r.ok && r.data.status === 'stale' && r.data.version === 2);
  const opR = uuid();
  await check('D6c', '競合の版を採用→正本が競合の中身で版3', async () => {
    const r = await rpc(db, 'O', 'poc10_resolve', { p_op_id: opR, p_conflict_id: conflict, p_keep: 'conflict', p_base_version: 2, p_device: 'ipad' });
    const row = (await admin('select version, title, body from public.poc10_phrases where id = $1', [p2]))[0];
    const c = (await admin('select resolved, resolution from public.poc10_conflicts where id = $1', [conflict]))[0];
    return { ok: r.ok, data: { r: r.data, row, c } };
  }, (r) => r.ok && r.data.r.status === 'resolved' && r.data.row.version === 3 && r.data.row.title === 'B-ipad' && r.data.c.resolved && r.data.c.resolution === 'conflict');
  await check('D6d', '片付けの再送→同じ答え、版は3のまま', async () => {
    const r = await rpc(db, 'O', 'poc10_resolve', { p_op_id: opR, p_conflict_id: conflict, p_keep: 'conflict', p_base_version: 2 });
    const row = (await admin('select version from public.poc10_phrases where id = $1', [p2]))[0];
    return { ok: r.ok, data: { r: r.data, v: row.version } };
  }, (r) => r.ok && r.data.r.replay && r.data.v === 3);
  await check('D6e', '片付けは取り込みで伝わる（resolved）', () => rpc(db, 'O', 'poc10_pull', { p_after: 0, p_limit: 500 }),
    (r) => r.ok && r.data.conflicts.some((c) => c.id === conflict && c.resolved === true));

  // D7: other roles
  const fresh = uuid();
  await check('D7a', '未ログイン：送る', () => rpc(db, 'N', 'poc10_push', { p_op_id: uuid(), p_id: fresh, p_base_version: 0, p_title: 'n', p_body: body(1) }), (r) => !r.ok);
  await check('D7b', '未ログイン：取り込み', () => rpc(db, 'N', 'poc10_pull', { p_after: 0 }), (r) => !r.ok);
  await check('D7c', '未ログイン：表の取得', () => as(db, 'N', 'select * from public.poc10_phrases'), (r) => !r.ok);
  await check('D7d', '未許可X：送る（新規）', () => rpc(db, 'X', 'poc10_push', { p_op_id: uuid(), p_id: fresh, p_base_version: 0, p_title: 'x', p_body: body(1) }), (r) => !r.ok);
  await check('D7e', '未許可X：Oのフレーズを版を合わせて上書き', () => rpc(db, 'X', 'poc10_push', { p_op_id: uuid(), p_id: p2, p_base_version: 3, p_title: 'hacked', p_body: body(666) }), (r) => !r.ok);
  await check('D7f', '未許可X：取り込み', () => rpc(db, 'X', 'poc10_pull', { p_after: 0, p_limit: 500 }),
    (r) => !r.ok || (r.data.phrases.length === 0 && r.data.conflicts.length === 0));
  await check('D7g', '許可済みY：Oのフレーズを版を合わせて上書き', () => rpc(db, 'Y', 'poc10_push', { p_op_id: uuid(), p_id: p2, p_base_version: 3, p_title: 'hacked', p_body: body(666) }), (r) => !r.ok);
  await check('D7h', '許可済みY：Oのフレーズを古い版で送る（競合として入れる）', () => rpc(db, 'Y', 'poc10_push', { p_op_id: uuid(), p_id: p2, p_base_version: 1, p_title: 'hacked', p_body: body(666) }), (r) => !r.ok);
  await check('D7i', '許可済みY：取り込みはOの分を含まない', () => rpc(db, 'Y', 'poc10_pull', { p_after: 0, p_limit: 500 }),
    (r) => r.ok && r.data.phrases.length === 0 && r.data.conflicts.length === 0);
  await check('D7j', '許可済みY：容量の関数はYの分だけ', () => rpc(db, 'Y', 'poc10_usage'), (r) => r.ok && r.data.phrases === 0 && r.data.conflicts === 0);
  await check('D7k', 'Oのフレーズは無事（版3・B-ipad）', async () => ({ ok: true, data: await admin('select version, title from public.poc10_phrases where id = $1', [p2]) }),
    (r) => r.data[0].version === 3 && r.data[0].title === 'B-ipad');
  await check('D7l', '未ログイン：容量の関数', () => rpc(db, 'N', 'poc10_usage'), (r) => !r.ok);

  // D8: direct writes
  await check('D8a', '本人：表へ直接追加', () => as(db, 'O', `insert into public.poc10_phrases (id, owner_id, body, version, change_seq) values ($1, $2, '{}', 1, 1)`, [uuid(), U.O]), (r) => !r.ok);
  await check('D8b', '本人：表を直接更新（版を飛ばす）', () => as(db, 'O', `update public.poc10_phrases set version = 99 where id = $1`, [p2]), (r) => !r.ok || r.rowCount === 0);
  await check('D8c', '本人：表を直接削除', () => as(db, 'O', `delete from public.poc10_phrases where id = $1`, [p2]), (r) => !r.ok || r.rowCount === 0);
  await check('D8d', '本人：送信の記録を読む', () => as(db, 'O', `select * from poc10_private.ops`), (r) => !r.ok);
  await check('D8e', '本人：競合の表へ直接追加', () => as(db, 'O', `insert into public.poc10_conflicts (id, phrase_id, owner_id, base_version, server_version, body, change_seq) values ($1, $1, $2, 0, 0, '{}', 1)`, [uuid(), U.O]), (r) => !r.ok);

  // D9: usage
  await check('D9', '容量の関数（本人）', () => rpc(db, 'O', 'poc10_usage'),
    (r) => r.ok && r.data.phrases === 4 && r.data.phrases_body_bytes > 0 && r.data.table_bytes.phrases > 0);

  // Big body is refused (protects the free plan)
  await check('D10', '256 KBを超える中身は拒否', () => rpc(db, 'O', 'poc10_push', { p_op_id: uuid(), p_id: uuid(), p_base_version: 0, p_title: 'big', p_body: { s: crypto.randomBytes(200000).toString('base64') } }),
    (r) => !r.ok);

  return results;
}

async function main() {
  const out = { generatedAt: new Date().toISOString(), postgres: null, variants: {} };
  let allGood = true;
  for (const [name, mutate] of Object.entries(VARIANTS)) {
    const dbName = 'poc10_' + name.replace(/-/g, '_');
    const { db, url } = await freshDb(dbName, mutate(SCHEMA10));
    if (!out.postgres) out.postgres = (await db.query('show server_version')).rows[0].server_version;
    const results = await runCases(db, url);
    await db.end();
    const failed = results.filter((r) => !r.pass);
    const verdict = name === 'correct' ? failed.length === 0 : failed.length > 0;
    if (!verdict) allGood = false;
    out.variants[name] = { cases: results.length, failed: failed.map((r) => r.id), verdict: verdict ? 'ok' : 'NG' };
    if (name === 'correct') out.correctCases = results;
    console.log(`${name.padEnd(24)} ${results.length - failed.length}/${results.length} passed` +
      (name === 'correct' ? (failed.length ? '  FAILED: ' + failed.map((r) => `${r.id} ${JSON.stringify(r.got)}`).join(' | ') : '')
        : `  -> detected by ${failed.map((r) => r.id).join(', ') || 'NOTHING'}`) +
      `  [${verdict ? 'ok' : 'NG'}]`);
  }
  out.overall = allGood ? 'pass' : 'fail';
  fs.mkdirSync(path.join(root, 'evidence'), { recursive: true });
  fs.writeFileSync(path.join(root, 'evidence', 'sql-auto.json'), JSON.stringify(out, null, 2) + '\n');
  console.log(`overall: ${out.overall}`);
  process.exit(allGood ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(2); });
