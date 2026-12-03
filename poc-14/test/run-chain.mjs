// POC-14 automatic check (spec §5.1-5.3) in Chromium (Playwright).
//   1. the whole chain on every test file, the broken files, 500 random edits, 100 repeats, PDFs made
//      C9 (sync) uses the real POC-10 engine (app/lib/sync.js) with two simulated devices (Dexie +
//      fake-indexeddb in Node) and the real SQL (poc-10/sql/schema.sql) on a local PostgreSQL
//   2. the sensitivity check: each broken joint must be found (spec §5.2)
// Usage: node poc-14/test/run-chain.mjs [random=500]
// Needs a local PostgreSQL (DATABASE_URL, default postgres://postgres:postgres@127.0.0.1:5432/postgres).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { serve } from './serve.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const repo = path.resolve(root, '..');
const RANDOM = Number(process.argv[2] || 500);
const { freshDb, connect, as, rpc } = await import(pathToFileURL(path.join(repo, 'poc-10', 'test', 'db.mjs')).href);
const sync = await import(pathToFileURL(path.join(root, 'app', 'lib', 'sync.js')).href);

execFileSync(process.execPath, [path.join(here, 'make-fixtures.mjs')], { stdio: 'inherit' });

// ---- the cloud: real SQL on a local PostgreSQL, two devices of the same account ----
const { db: admin, url } = await freshDb('poc14_chain');
const conn = await connect(url);
function remoteFor() {
  const call = async (fn, args) => {
    const r = await rpc(conn, 'O', fn, args);
    if (!r.ok) throw new sync.RemoteError('server', r.message);
    return r.data;
  };
  return {
    push: (a) => call('poc10_push', a), resolve: (a) => call('poc10_resolve', a),
    pull: (after, limit) => call('poc10_pull', { p_after: after, p_limit: limit }),
    fetchPhrase: async (id) => (await as(conn, 'O', 'select * from public.poc10_phrases where id = $1', [id])).rows[0] || null,
  };
}
const devA = sync.openLocal(Dexie, 'poc14-pc'); await devA.open();
const devB = sync.openLocal(Dexie, 'poc14-ipad'); await devB.open();
const A = sync.createSync({ db: devA, remote: remoteFor(), device: 'PC（模擬）' });
const B = sync.createSync({ db: devB, remote: remoteFor(), device: 'iPad（模擬）' });
let synced = 0;
async function nodeSync(body, id) {
  const rec = await A.create({ title: `POC-14 ${id}`, body });
  let r = await A.syncNow(); if (!r.ok) throw new Error('push failed ' + r.error.kind);
  r = await B.syncNow(); if (!r.ok) throw new Error('pull failed ' + r.error.kind);
  const got = await devB.phrases.get(rec.id);
  if (!got) throw new Error('not on the other device');
  synced++;
  return got.body;
}

// ---- run the page ----
const server = await serve(0);
const base = `http://localhost:${server.address().port}/index.html`;
const browser = await chromium.launch({ args: ['--js-flags=--expose-gc', '--enable-precise-memory-info'] });
async function run(query, { withSync = true } = {}) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (withSync) {
    await page.exposeFunction('__nodeSyncImpl', nodeSync);
    await page.addInitScript(() => { window.__nodeSync = (b, id) => window.__nodeSyncImpl(b, id); });
  }
  await page.goto(`${base}?offline&auto&${query}`);
  await page.waitForFunction(() => window.__auto, null, { timeout: 900000 });
  const auto = await page.evaluate(() => window.__auto);
  await page.close();
  return { auto, errors };
}

const t0 = Date.now();
const main = await run(`random=${RANDOM}&pdf=1`);
const res = main.auto.results;
const failed = res.filter((r) => r.pass === false);
console.log(`chain: ${res.length} items, failed ${failed.length}, limited ${res.filter((r) => r.limited).length}, synced ${synced}`);
for (const r of failed) console.log('  NG', r.file, r.id, r.label, (r.detail || '').split('\n')[0]);
const byId = {};
for (const r of res) { byId[r.id] = byId[r.id] || { pass: 0, fail: 0, limited: 0 }; byId[r.id][r.pass === false ? 'fail' : r.limited ? 'limited' : 'pass']++; }
console.log('  by check:', JSON.stringify(byId));
console.log('  page errors:', main.errors.length ? main.errors : 'none');

// ---- sensitivity: one broken joint at a time ----
const MUTATIONS = {
  rebuildAll: '③で触っていない小節まで書き直す',
  dropTies: '③でタイの印を付けない',
  transposeOriginal: '一時移調で正本を書き換える',
  graceBefore: '再生で前打音を拍の前に置く（POC-06の決めごと違反）',
  tieOwnPosition: '分析でタイの続きを自分の位置のコードで見る',
  syncDropsChords: '同期でコードが1つ落ちる',
  pdfDropsTie: 'PDFに渡すときタイを切る',
};
const sens = [];
for (const [m, label] of Object.entries(MUTATIONS)) {
  const r = await run(`random=0&pdf=0&mut=${m}`);
  const caught = r.auto.results.filter((x) => x.pass === false);
  sens.push({ mutation: m, label, caught: caught.length, by: [...new Set(caught.map((x) => x.id))], example: caught[0] ? `${caught[0].file} ${caught[0].id}: ${(caught[0].detail || '').split('\n')[0]}` : null });
  console.log(`  mutation ${m}: ${caught.length ? 'caught' : 'NOT caught'} (${caught.length} by ${[...new Set(caught.map((x) => x.id))].join(',')})`);
}

const out = {
  at: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000), browser: browser.version(), random: RANDOM,
  summary: { items: res.length, failed: failed.length, limited: res.filter((r) => r.limited).length, synced, byCheck: byId },
  sensitivity: sens, perf: main.auto.perf, results: res, pageErrors: main.errors,
};
fs.mkdirSync(path.join(root, 'evidence'), { recursive: true });
fs.writeFileSync(path.join(root, 'evidence', 'results-auto.json'), JSON.stringify(out, null, 1));
await browser.close(); server.close(); await conn.end(); await admin.end();
const ok = failed.length === 0 && sens.every((s) => s.caught > 0) && main.errors.length === 0;
console.log(ok ? 'ALL PASS' : 'SOMETHING FAILED');
process.exit(ok ? 0 : 1);
