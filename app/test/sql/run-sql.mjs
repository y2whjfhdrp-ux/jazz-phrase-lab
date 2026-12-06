// 本番のSQL（supabase/schema.sql）の自動検証。POC-10の D1〜D10 を本番の表に移し、F1の分（古い版の上書き・自己テスト・許可リスト）を足した。
// わざと壊したSQL（よくある間違い）を、どれかの項目が必ず見抜くことも確かめる（感度）。
// 使い方：DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/postgres npm run test:sql
import crypto from 'node:crypto';
import { freshDb, connect, as, rpc, U, SCHEMA } from './db.mjs';

const uuid = () => crypto.randomUUID();

function mustReplace(text, from, to) {
  if (!text.includes(from)) throw new Error(`壊したSQLを作れません（文が見つからない）：${from.slice(0, 80)}`);
  return text.split(from).join(to);
}

// よくある間違い。どれも、少なくとも1つの項目で見抜けること
const VARIANTS = {
  correct: (s) => s,
  'no-version-check': (s) => mustReplace(s, 'elsif has_cur and cur.rev = p_base_rev then', 'elsif has_cur then'),
  'no-op-replay': (s) => mustReplace(s, 'if prev is not null then\n    if not mine then\n      raise exception \'not allowed\' using errcode = \'42501\';\n    end if;\n    return prev || jsonb_build_object(\'replay\', true);\n  end if;\n\n  select * into cur', 'if false then\n  end if;\n\n  select * into cur'),
  'no-owner-check-in-push': (s) => mustReplace(s, 'if has_cur and cur.owner_id <> uid then', 'if false then'),
  'direct-writes-allowed': (s) => s + '\ngrant insert, update, delete on table public.phrases to authenticated;\n' +
    'create policy "owner write" on public.phrases for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));\n',
  'no-allowlist-check': (s) => mustReplace(s, 'if uid is null or not jpl_private.is_allowed() then', 'if uid is null then'),
  'pull-without-rls': (s) => mustReplace(s, 'stable\nsecurity invoker\nset search_path = \'\'\nas $$\n  with ch', 'stable\nsecurity definer\nset search_path = \'\'\nas $$\n  with ch'),
  'resolve-any-owner': (s) => mustReplace(s, 'where x.id = p_conflict_id and x.owner_id = uid for update', 'where x.id = p_conflict_id for update'),
  'no-schema-guard': (s) => mustReplace(s, 'if has_cur and v_schema < cur.schema then', 'if false then'),
  'selftest-not-hidden': (s) => mustReplace(s, 'p.change_seq > p_after and p.selftest = coalesce(p_selftest, false)', 'p.change_seq > p_after'),
  'cleanup-any-owner': (s) => mustReplace(s, 'delete from public.phrases p where p.owner_id = uid and p.selftest;', 'delete from public.phrases p where p.selftest;'),
  'cleanup-everything': (s) => mustReplace(s, 'delete from public.phrases p where p.owner_id = uid and p.selftest;', 'delete from public.phrases p where p.owner_id = uid;'),
  'no-allowlist-copy': (s) => mustReplace(s, "if to_regclass('public.poc09_allowed_users') is not null then", 'if false then'),
  'get-without-rls': (s) => mustReplace(s, 'stable\nsecurity invoker\nset search_path = \'\'\nas $$\n  select to_jsonb(p)', 'stable\nsecurity definer\nset search_path = \'\'\nas $$\n  select to_jsonb(p)'),
};

/** 送る中身（フレーズ1件の、同期の記録を除いた全部） */
const doc = (n, extra = {}) => ({ schema: 2, title: 't' + n, meta: { tags: [] }, score: { notes: n }, deleted: false, ...extra });

async function runCases(db, url) {
  const results = [];
  const check = async (id, what, fn, pass) => {
    let r;
    try {
      r = await fn();
    } catch (e) {
      r = { ok: false, code: 'HARNESS', message: e.message };
    }
    let ok = false;
    try {
      ok = !!pass(r);
    } catch {
      ok = false;
    }
    results.push({ id, what, pass: ok, got: r && r.ok ? (r.data ?? { rowCount: r.rowCount }) : { error: r && (r.code || r.message) } });
  };
  const admin = async (sql, params = []) => (await db.query(sql, params)).rows;
  const push = (who, a) => rpc(db, who, 'jpl_push', a);

  // A：許可リスト
  await check('A1', 'POC-09の許可リストから持ち主が写っている', async () => ({ ok: true, data: await admin('select user_id from jpl_private.allowed_users order by user_id') }),
    (r) => r.data.some((x) => x.user_id === U.O));
  await check('A2', 'だれ？（持ち主）→許可済み', () => rpc(db, 'O', 'jpl_whoami'), (r) => r.ok && r.data.allowed === true && r.data.user === U.O);
  await check('A3', 'だれ？（未許可X）→未許可', () => rpc(db, 'X', 'jpl_whoami'), (r) => r.ok && r.data.allowed === false);
  await check('A4', 'だれ？（未ログイン）→断る', () => rpc(db, 'N', 'jpl_whoami'), (r) => !r.ok);
  await check('A5', '本人：許可リストに自分を足せない', () => as(db, 'X', `insert into jpl_private.allowed_users (user_id) values ($1)`, [U.X]), (r) => !r.ok);

  // D1：新規・更新・ゴミ箱
  const p1 = uuid();
  const seqs = [];
  await check('D1a', '新規（版0から）', () => push('O', { p_op_id: uuid(), p_id: p1, p_base_rev: 0, p_doc: doc(1, { title: 'A' }), p_device: 'pc' }),
    (r) => { seqs.push(r.data.seq); return r.ok && r.data.status === 'applied' && r.data.rev === 1; });
  await check('D1b', '更新（版1から）', () => push('O', { p_op_id: uuid(), p_id: p1, p_base_rev: 1, p_doc: doc(2, { title: 'A2' }), p_device: 'pc' }),
    (r) => { seqs.push(r.data.seq); return r.ok && r.data.status === 'applied' && r.data.rev === 2 && seqs[1] > seqs[0]; });
  await check('D1c', 'ゴミ箱に入れる（版2から）', () => push('O', { p_op_id: uuid(), p_id: p1, p_base_rev: 2, p_doc: doc(2, { title: 'A2', deleted: true }), p_device: 'pc' }),
    (r) => r.ok && r.data.status === 'applied' && r.data.rev === 3);
  await check('D1d', '行は1つ、版3、削除の印・名前・形の版は中身から、中身は残る', async () => ({ ok: true, data: await admin('select rev, deleted, title, schema, doc, owner_id from public.phrases where id = $1', [p1]) }),
    (r) => r.data.length === 1 && r.data[0].rev === 3 && r.data[0].deleted === true && r.data[0].title === 'A2' && r.data[0].schema === 2 && r.data[0].doc.score.notes === 2 && r.data[0].owner_id === U.O);
  await check('D1e', '知らない項目も中身ごと残る', async () => {
    const id = uuid();
    await push('O', { p_op_id: uuid(), p_id: id, p_base_rev: 0, p_doc: doc(1, { future: { x: 1 } }) });
    return { ok: true, data: await admin('select doc from public.phrases where id = $1', [id]) };
  }, (r) => r.data[0].doc.future.x === 1);

  // D2：古い版をもとに送る→競合
  const p2 = uuid();
  await push('O', { p_op_id: uuid(), p_id: p2, p_base_rev: 0, p_doc: doc(10, { title: 'B' }), p_device: 'pc' });
  await push('O', { p_op_id: uuid(), p_id: p2, p_base_rev: 1, p_doc: doc(11, { title: 'B-pc' }), p_device: 'pc' });
  const opC = uuid();
  await check('D2a', '古い版（1）をもとに送る→競合', () => push('O', { p_op_id: opC, p_id: p2, p_base_rev: 1, p_doc: doc(12, { title: 'B-ipad' }), p_device: 'ipad' }),
    (r) => r.ok && r.data.status === 'conflict' && r.data.conflict_id === opC && r.data.rev === 2);
  await check('D2b', '正本は変わらない', async () => ({ ok: true, data: await admin('select rev, title, doc from public.phrases where id = $1', [p2]) }),
    (r) => r.data[0].rev === 2 && r.data[0].title === 'B-pc' && r.data[0].doc.score.notes === 11);
  await check('D2c', '競合の版は送った中身と同じ', async () => ({ ok: true, data: await admin('select * from public.phrase_conflicts where phrase_id = $1', [p2]) }),
    (r) => r.data.length === 1 && r.data[0].title === 'B-ipad' && r.data[0].doc.score.notes === 12 && r.data[0].base_rev === 1 && r.data[0].server_rev === 2 && !r.data[0].resolved);
  await check('D2d', '既にあるIDに版0で送る→競合（上書きしない）', () => push('O', { p_op_id: uuid(), p_id: p2, p_base_rev: 0, p_doc: doc(13, { title: 'dup' }) }),
    (r) => r.ok && r.data.status === 'conflict');

  // D3：同じ送信番号の再送
  const p3 = uuid();
  const op3 = uuid();
  const first = await push('O', { p_op_id: op3, p_id: p3, p_base_rev: 0, p_doc: doc(20) });
  await check('D3a', '成功の後に同じ送信番号で再送→前の答え', () => push('O', { p_op_id: op3, p_id: p3, p_base_rev: 0, p_doc: doc(20) }),
    (r) => r.ok && r.data.status === 'applied' && r.data.rev === 1 && r.data.seq === first.data.seq && r.data.replay === true);
  await check('D3b', '再送しても行1つ・版1・競合0', async () => ({
    ok: true,
    data: {
      rows: await admin('select rev from public.phrases where id = $1', [p3]),
      conflicts: (await admin('select count(*)::int n from public.phrase_conflicts where phrase_id = $1', [p3]))[0].n,
    },
  }), (r) => r.data.rows.length === 1 && r.data.rows[0].rev === 1 && r.data.conflicts === 0);
  await push('O', { p_op_id: uuid(), p_id: p3, p_base_rev: 1, p_doc: doc(21) });
  await check('D3c', '他の更新の後でも、古い送信番号の再送は前の答え（自分と競合しない）', () => push('O', { p_op_id: op3, p_id: p3, p_base_rev: 0, p_doc: doc(20) }),
    (r) => r.ok && r.data.status === 'applied' && r.data.replay === true);
  await check('D3d', '競合の後に同じ送信番号で再送→同じ競合、増えない', async () => {
    const r = await push('O', { p_op_id: opC, p_id: p2, p_base_rev: 1, p_doc: doc(12, { title: 'B-ipad' }), p_device: 'ipad' });
    const n = (await admin('select count(*)::int n from public.phrase_conflicts where phrase_id = $1', [p2]))[0].n;
    return { ok: r.ok, data: { ...r.data, n } };
  }, (r) => r.ok && r.data.status === 'conflict' && r.data.conflict_id === opC && r.data.n === 2);
  await check('D3e', '別の人の送信番号を使う→断る', () => push('Y', { p_op_id: op3, p_id: uuid(), p_base_rev: 0, p_doc: doc(1) }), (r) => !r.ok);

  // D4：同じ版をもとに2本の接続から同時に送る（20回）
  {
    const c1 = await connect(url);
    const c2 = await connect(url);
    const p4 = uuid();
    await push('O', { p_op_id: uuid(), p_id: p4, p_base_rev: 0, p_doc: doc(0) });
    let good = 0;
    for (let i = 0; i < 20; i++) {
      const v = (await admin('select rev from public.phrases where id = $1', [p4]))[0].rev;
      const [a, b] = await Promise.all([
        rpc(c1, 'O', 'jpl_push', { p_op_id: uuid(), p_id: p4, p_base_rev: v, p_doc: doc(i, { by: 'pc' }) }),
        rpc(c2, 'O', 'jpl_push', { p_op_id: uuid(), p_id: p4, p_base_rev: v, p_doc: doc(i, { by: 'ipad' }) }),
      ]);
      if ([a.data && a.data.status, b.data && b.data.status].sort().join('+') === 'applied+conflict') good++;
    }
    await c1.end();
    await c2.end();
    await check('D4', '同時に送る20回、毎回1つ採用・1つ競合', async () => ({ ok: true, data: { good } }), (r) => r.data.good === 20);
  }

  // D5：取り込み
  await check('D5a', '取り込み（0より後）：本人の分だけ、通し番号の順、持ち主の列は出さない', () => rpc(db, 'O', 'jpl_pull', { p_after: 0, p_limit: 500 }),
    (r) => {
      const ps = r.data.phrases;
      const sorted = ps.every((x, i) => i === 0 || x.change_seq > ps[i - 1].change_seq);
      return r.ok && ps.length === 5 && sorted && ps.every((x) => !('owner_id' in x) && x.doc && typeof x.rev === 'number') && r.data.conflicts.length >= 2 + 20 && r.data.cursor > 0;
    });
  await check('D5b', '取り込み（途中から）：指定より後だけ', async () => {
    const all = (await rpc(db, 'O', 'jpl_pull', { p_after: 0, p_limit: 500 })).data;
    const mid = all.phrases[1].change_seq;
    const r = await rpc(db, 'O', 'jpl_pull', { p_after: mid, p_limit: 500 });
    return { ok: r.ok, data: { mid, got: r.data.phrases.map((x) => x.change_seq).concat(r.data.conflicts.map((x) => x.change_seq)) } };
  }, (r) => r.ok && r.data.got.length > 0 && r.data.got.every((s) => s > r.data.mid));
  await check('D5c', '3件ずつに分けても全部そろう', async () => {
    let cursor = 0;
    const seen = [];
    let guard = 0;
    for (;;) {
      const r = await rpc(db, 'O', 'jpl_pull', { p_after: cursor, p_limit: 3 });
      if (!r.ok) return r;
      seen.push(...r.data.phrases.map((x) => 'p' + x.change_seq), ...r.data.conflicts.map((x) => 'c' + x.change_seq));
      cursor = r.data.cursor;
      if (!r.data.more || ++guard > 100) break;
    }
    const all = (await rpc(db, 'O', 'jpl_pull', { p_after: 0, p_limit: 500 })).data;
    return { ok: true, data: { n: seen.length, total: all.phrases.length + all.conflicts.length, uniq: new Set(seen).size } };
  }, (r) => r.ok && r.data.n === r.data.total && r.data.uniq === r.data.n);
  await check('D5d', '1件を読む（本人）', () => rpc(db, 'O', 'jpl_get', { p_id: p2 }), (r) => r.ok && r.data.rev === 2 && r.data.title === 'B-pc' && !('owner_id' in r.data));
  await check('D5e', '1件を読む（許可済みY）：Oのフレーズは見えない', () => rpc(db, 'Y', 'jpl_get', { p_id: p2 }), (r) => r.ok && r.data === null);

  // D6：競合を片付ける
  const conflict = ((await admin('select id from public.phrase_conflicts where phrase_id = $1 and title = $2', [p2, 'B-ipad']))[0] || { id: uuid() }).id;
  await check('D6a', '許可済みYは他人の競合を片付けられない', () => rpc(db, 'Y', 'jpl_resolve', { p_op_id: uuid(), p_conflict_id: conflict, p_keep: 'conflict', p_base_rev: 2 }), (r) => !r.ok);
  await check('D6b', '版が変わっていたら採用しない（stale）', () => rpc(db, 'O', 'jpl_resolve', { p_op_id: uuid(), p_conflict_id: conflict, p_keep: 'conflict', p_base_rev: 1 }),
    (r) => r.ok && r.data.status === 'stale' && r.data.rev === 2);
  const opR = uuid();
  await check('D6c', '競合の版を採用→正本が競合の中身で版3', async () => {
    const r = await rpc(db, 'O', 'jpl_resolve', { p_op_id: opR, p_conflict_id: conflict, p_keep: 'conflict', p_base_rev: 2, p_device: 'ipad' });
    const row = (await admin('select rev, title, doc from public.phrases where id = $1', [p2]))[0];
    const c = (await admin('select resolved, resolution from public.phrase_conflicts where id = $1', [conflict]))[0];
    return { ok: r.ok, data: { r: r.data, row, c } };
  }, (r) => r.ok && r.data.r.status === 'resolved' && r.data.row.rev === 3 && r.data.row.title === 'B-ipad' && r.data.c.resolved && r.data.c.resolution === 'conflict');
  await check('D6d', '片付けの再送→同じ答え、版は3のまま', async () => {
    const r = await rpc(db, 'O', 'jpl_resolve', { p_op_id: opR, p_conflict_id: conflict, p_keep: 'conflict', p_base_rev: 2 });
    const row = (await admin('select rev from public.phrases where id = $1', [p2]))[0];
    return { ok: r.ok, data: { r: r.data, v: row.rev } };
  }, (r) => r.ok && r.data.r.replay && r.data.v === 3);
  await check('D6e', '片付けは取り込みで伝わる', () => rpc(db, 'O', 'jpl_pull', { p_after: 0, p_limit: 500 }),
    (r) => r.ok && r.data.conflicts.some((c) => c.id === conflict && c.resolved === true));

  // D7：ほかの役
  const fresh = uuid();
  await check('D7a', '未ログイン：送る', () => push('N', { p_op_id: uuid(), p_id: fresh, p_base_rev: 0, p_doc: doc(1) }), (r) => !r.ok);
  await check('D7b', '未ログイン：取り込み', () => rpc(db, 'N', 'jpl_pull', { p_after: 0 }), (r) => !r.ok);
  await check('D7c', '未ログイン：表を読む', () => as(db, 'N', 'select * from public.phrases'), (r) => !r.ok);
  await check('D7d', '未許可X：送る（新規）', () => push('X', { p_op_id: uuid(), p_id: fresh, p_base_rev: 0, p_doc: doc(1) }), (r) => !r.ok);
  await check('D7e', '未許可X：Oのフレーズを版を合わせて上書き', () => push('X', { p_op_id: uuid(), p_id: p2, p_base_rev: 3, p_doc: doc(666, { title: 'hacked' }) }), (r) => !r.ok);
  await check('D7f', '未許可X：取り込み', () => rpc(db, 'X', 'jpl_pull', { p_after: 0, p_limit: 500 }), (r) => !r.ok || (r.data.phrases.length === 0 && r.data.conflicts.length === 0));
  await check('D7g', '許可済みY：Oのフレーズを版を合わせて上書き', () => push('Y', { p_op_id: uuid(), p_id: p2, p_base_rev: 3, p_doc: doc(666, { title: 'hacked' }) }), (r) => !r.ok);
  await check('D7h', '許可済みY：Oのフレーズを古い版で送る（競合として入れる）', () => push('Y', { p_op_id: uuid(), p_id: p2, p_base_rev: 1, p_doc: doc(666, { title: 'hacked' }) }), (r) => !r.ok);
  await check('D7i', '許可済みY：取り込みにOの分は入らない', () => rpc(db, 'Y', 'jpl_pull', { p_after: 0, p_limit: 500 }), (r) => r.ok && r.data.phrases.length === 0 && r.data.conflicts.length === 0);
  await check('D7j', 'Oのフレーズは無事（版3・B-ipad）', async () => ({ ok: true, data: await admin('select rev, title from public.phrases where id = $1', [p2]) }),
    (r) => r.data[0].rev === 3 && r.data[0].title === 'B-ipad');
  await check('D7k', '未許可X：表を直接読む→0件', () => as(db, 'X', 'select * from public.phrases'), (r) => !r.ok || r.rows.length === 0);

  // D8：表への直接の書き込み
  await check('D8a', '本人：表へ直接追加', () => as(db, 'O', `insert into public.phrases (id, owner_id, schema, doc, rev, change_seq) values ($1, $2, 2, '{}', 1, 1)`, [uuid(), U.O]), (r) => !r.ok);
  await check('D8b', '本人：表を直接更新（版を飛ばす）', () => as(db, 'O', `update public.phrases set rev = 99 where id = $1`, [p2]), (r) => !r.ok || r.rowCount === 0);
  await check('D8c', '本人：表を直接削除', () => as(db, 'O', `delete from public.phrases where id = $1`, [p2]), (r) => !r.ok || r.rowCount === 0);
  await check('D8d', '本人：送信の記録を読む', () => as(db, 'O', `select * from jpl_private.ops`), (r) => !r.ok);
  await check('D8e', '本人：競合の表へ直接追加', () => as(db, 'O', `insert into public.phrase_conflicts (id, phrase_id, owner_id, base_rev, server_rev, schema, doc, change_seq) values ($1, $1, $2, 0, 0, 2, '{}', 1)`, [uuid(), U.O]), (r) => !r.ok);

  // D10：大きすぎる中身・形の版がない中身
  await check('D10a', '256 KBを超える中身は断る', () => push('O', { p_op_id: uuid(), p_id: uuid(), p_base_rev: 0, p_doc: doc(0, { s: crypto.randomBytes(200000).toString('base64') }) }), (r) => !r.ok);
  await check('D10b', '形の版（schema）がない中身は断る', () => push('O', { p_op_id: uuid(), p_id: uuid(), p_base_rev: 0, p_doc: { title: 'x' } }), (r) => !r.ok);

  // S：古い版のアプリからの上書きを断る（設計§3.3の③）
  const p5 = uuid();
  await push('O', { p_op_id: uuid(), p_id: p5, p_base_rev: 0, p_doc: doc(30, { schema: 3, title: 'v3' }) });
  await check('S1', '版3で保存されたものに、版2のアプリが版を合わせて上書き→断る（outdated）', () => push('O', { p_op_id: uuid(), p_id: p5, p_base_rev: 1, p_doc: doc(31, { title: 'old app' }) }),
    (r) => r.ok && r.data.status === 'outdated' && r.data.schema === 3);
  await check('S2', '古いアプリのゴミ箱の印も断る', () => push('O', { p_op_id: uuid(), p_id: p5, p_base_rev: 1, p_doc: doc(30, { deleted: true }) }),
    (r) => r.ok && r.data.status === 'outdated');
  await check('S3', '正本は版3の中身のまま・競合の版も作らない', async () => ({
    ok: true,
    data: {
      row: (await admin('select rev, schema, title, deleted from public.phrases where id = $1', [p5]))[0],
      n: (await admin('select count(*)::int n from public.phrase_conflicts where phrase_id = $1', [p5]))[0].n,
    },
  }), (r) => r.data.row.rev === 1 && r.data.row.schema === 3 && r.data.row.title === 'v3' && !r.data.row.deleted && r.data.n === 0);
  await check('S4', '同じ版・新しい版のアプリなら送れる', () => push('O', { p_op_id: uuid(), p_id: p5, p_base_rev: 1, p_doc: doc(32, { schema: 3, title: 'v3b' }) }),
    (r) => r.ok && r.data.status === 'applied' && r.data.rev === 2);

  // T：自己テストの行
  const t1 = uuid();
  const before = (await rpc(db, 'O', 'jpl_pull', { p_after: 0, p_limit: 500 })).data.cursor;
  await push('O', { p_op_id: uuid(), p_id: t1, p_base_rev: 0, p_doc: doc(40, { selftest: true, title: '自己テスト' }) });
  await push('O', { p_op_id: uuid(), p_id: t1, p_base_rev: 0, p_doc: doc(41, { selftest: true, title: '自己テスト（競合）' }) });
  const ty = uuid();
  await push('Y', { p_op_id: uuid(), p_id: ty, p_base_rev: 0, p_doc: doc(50, { selftest: true }) });
  await check('T1', 'ふつうの取り込みには自己テストの行が出ない', () => rpc(db, 'O', 'jpl_pull', { p_after: before, p_limit: 500 }),
    (r) => r.ok && !r.data.phrases.some((p) => p.id === t1) && !r.data.conflicts.some((c) => c.phrase_id === t1));
  await check('T2', '自己テストの取り込みには出る（本人の分だけ）', () => rpc(db, 'O', 'jpl_pull', { p_after: 0, p_limit: 500, p_selftest: true }),
    (r) => r.ok && r.data.phrases.length === 1 && r.data.phrases[0].id === t1 && r.data.conflicts.length === 1);
  await check('T3', '後片付け：本人の自己テストの行だけを消す', async () => {
    const r = await rpc(db, 'O', 'jpl_selftest_cleanup');
    return { ok: r.ok, data: { r: r.data } };
  }, (r) => r.ok && r.data.r.phrases === 1 && r.data.r.conflicts === 1);
  await check('T4', '後片付けの後：Yの自己テストとOのふつうの行は残る', async () => ({
    ok: true,
    data: {
      y: (await admin('select count(*)::int n from public.phrases where id = $1', [ty]))[0].n,
      o: (await admin('select count(*)::int n from public.phrases where owner_id = $1 and not selftest', [U.O]))[0].n,
      t: (await admin('select count(*)::int n from public.phrases where id = $1', [t1]))[0].n,
    },
  }), (r) => r.data.y === 1 && r.data.o === 6 && r.data.t === 0);
  await check('T5', '未ログイン：後片付けは断る', () => rpc(db, 'N', 'jpl_selftest_cleanup'), (r) => !r.ok);

  return results;
}

async function main() {
  let allGood = true;
  for (const [name, mutate] of Object.entries(VARIANTS)) {
    const dbName = 'jpl_sql_' + name.replace(/-/g, '_');
    const { db, url } = await freshDb(dbName, mutate(SCHEMA));
    // 壊したSQLでは途中で前提が崩れて先へ進めないことがある：それも「見抜いた」に数える
    const results = await runCases(db, url).catch((e) => [{ id: '途中で停止', pass: false, got: { error: e.message } }]);
    await db.end();
    const failed = results.filter((r) => !r.pass);
    const verdict = name === 'correct' ? failed.length === 0 : failed.length > 0;
    if (!verdict) allGood = false;
    console.log(
      `${name.padEnd(24)} ${results.length - failed.length}/${results.length} 合格` +
        (name === 'correct'
          ? failed.length
            ? '  不合格：' + failed.map((r) => `${r.id} ${JSON.stringify(r.got)}`).join(' | ')
            : ''
          : `  → 見抜いた項目：${failed.map((r) => r.id).join(', ') || 'なし'}`) +
        `  [${verdict ? 'ok' : 'NG'}]`,
    );
  }
  console.log(allGood ? '結果：合格' : '結果：不合格');
  process.exit(allGood ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(2);
});
