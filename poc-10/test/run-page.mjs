// POC-10 check of the page (site/v1, site/v2) in Chromium (spec 4.3, P1-P6).
// Supabase is imitated by this script: requests to the fake project URL are
// answered by the real SQL functions (sql/schema.sql) on a local PostgreSQL,
// as the signed-in owner. The network can be cut per browser:
//   down   : the request fails (no connection)
//   lost   : the cloud does the work, but the answer is cut off
//   paused : the project answers HTTP 540 (what a paused project may return)
// Usage: node tools/build-site.mjs && node test/run-page.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import pg from 'pg';
import { freshDb, as, rpc, U, root } from './db.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const siteDir = path.join(root, 'site');
const FAKE = 'https://fakeproject.supabase.test';

// ---- static server for site/ -------------------------------------------------------
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(siteDir, p);
  if (!file.startsWith(siteDir) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
  res.end(fs.readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

// ---- fake Supabase on top of the real SQL ---------------------------------------------
const { db: admin, url } = await freshDb('poc10_page');
const pool = new pg.Pool({ connectionString: url, max: 8 });
const replace = (s) => s.replace(/['"]/g, '');
// Config: point the page at the fake project (the real config.js is not used here).
const CONFIG_JS = `window.POC10_CONFIG = { url: '${FAKE}', publishableKey: 'sb_publishable_fake' };`;

function b64url(obj) { return Buffer.from(JSON.stringify(obj)).toString('base64url'); }
const exp = Math.floor(Date.now() / 1000) + 3600 * 6;
const SESSION = {
  access_token: `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({ sub: U.O, role: 'authenticated', exp, aud: 'authenticated' })}.sig`,
  token_type: 'bearer', expires_in: 3600 * 6, expires_at: exp, refresh_token: 'fake-refresh',
  user: { id: U.O, aud: 'authenticated', role: 'authenticated', email: 'o@example.test', user_metadata: { full_name: 'テスト利用者' }, app_metadata: { provider: 'google' } },
};

const results = [];
const record = (id, what, pass, detail = '') => {
  results.push({ id, what, pass: !!pass, detail });
  console.log(`${pass ? 'ok ' : 'NG '} ${id} ${what}${detail ? '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`);
};
const consoleErrors = [];
const browser = await chromium.launch();

async function newDevice(name, { width = 1024, height = 900 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  const dev = { name, ctx, net: 'ok' };
  await ctx.addInitScript(({ session, device }) => {
    if (!localStorage.getItem('poc10-auth')) localStorage.setItem('poc10-auth', JSON.stringify(session));
    if (!localStorage.getItem('poc10.device')) localStorage.setItem('poc10.device', JSON.stringify(device));
  }, { session: SESSION, device: name });
  await ctx.route('**/config.js', (route) => route.fulfill({ contentType: 'text/javascript', body: CONFIG_JS }));
  await ctx.route(`${FAKE}/**`, async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (dev.net === 'down') return route.abort('internetdisconnected');
    if (dev.net === 'paused') return route.fulfill({ status: 540, headers: cors, contentType: 'text/plain', body: 'Project paused (simulated)' });
    if (dev.net === 'restoring' && /\/rest\/v1\/rpc\//.test(req.url())) {
      return route.fulfill({ status: 404, headers: cors, contentType: 'application/json',
        body: JSON.stringify({ code: 'PGRST202', details: null, hint: null, message: 'Could not find the function public.poc10_push in the schema cache (simulated)' }) });
    }
    const reply = (status, data) => route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(data) });
    const client = await pool.connect();
    try {
      let m;
      if ((m = u.pathname.match(/^\/rest\/v1\/rpc\/([a-z0-9_]+)$/))) {
        const args = JSON.parse(req.postData() || '{}');
        const r = await rpc(client, 'O', m[1], args);
        if (dev.net === 'lost') { dev.lostCount = (dev.lostCount || 0) + 1; return route.abort('connectionreset'); }
        return r.ok ? reply(200, r.data) : reply(r.code === '42501' ? 403 : 400, { code: r.code, message: r.message });
      }
      if (u.pathname === '/rest/v1/poc10_phrases') {
        const id = replace((u.searchParams.get('id') || '').replace(/^eq\./, ''));
        const r = await as(client, 'O', 'select * from public.poc10_phrases where id = $1', [id]);
        return r.ok ? reply(200, r.rows) : reply(400, { code: r.code, message: r.message });
      }
      if (u.pathname === '/rest/v1/poc09_allowed_users') return reply(200, [{ user_id: U.O }]);
      if (u.pathname.startsWith('/auth/v1/user')) return reply(200, SESSION.user);
      return reply(404, { message: 'not imitated: ' + u.pathname });
    } finally {
      client.release();
    }
  });
  dev.page = await ctx.newPage();
  dev.page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const t = msg.text();
    if (/Failed to load resource|ERR_INTERNET_DISCONNECTED|ERR_CONNECTION_RESET|Failed to fetch|status of 540/.test(t)) return;
    consoleErrors.push(`${name}: ${t}`);
  });
  dev.page.on('pageerror', (e) => consoleErrors.push(`${name}: ${e}`));
  return dev;
}

const badge = (d) => d.page.textContent('#sync-badge');
async function waitBadge(d, re, timeout = 15000) {
  await d.page.waitForFunction((src) => new RegExp(src).test(document.querySelector('#sync-badge').textContent), re.source, { timeout });
}
async function syncClick(d) { await d.page.click('#btn-sync'); }
async function rows() { return (await admin.query('select id, title, body, version, deleted from public.poc10_phrases order by change_seq')).rows; }
async function conflictsRows() { return (await admin.query('select id, phrase_id, body, resolved, resolution from public.poc10_conflicts')).rows; }
async function openFirst(d) {
  if (await d.page.isVisible('#editor')) await d.page.click('#ed-close');
  await d.page.click('#list [data-open]');
  await d.page.waitForSelector('#editor:not([hidden])');
}
async function typeMemo(d, text) { await d.page.fill('#ed-memo', text); }

try {
  const pc = await newDevice('PC Chrome');
  const ipad = await newDevice('iPad Safari', { width: 1024, height: 1366 });

  // P1: create on PC -> synced -> appears on iPad
  {
    const t0 = Date.now();
    await pc.page.goto(base + 'v2/');
    await waitBadge(pc, /同期済み/);
    await pc.page.selectOption('#fixture', 'X01');
    await pc.page.click('#btn-new');
    await waitBadge(pc, /送信|待ち/, 3000).catch(() => {});
    const before = await badge(pc);
    await waitBadge(pc, /同期済み/, 10000);
    const ms = Date.now() - t0;
    const r = await rows();
    await ipad.page.goto(base + 'v2/');
    await waitBadge(ipad, /同期済み/);
    const shown = await ipad.page.textContent('#list');
    record('P1', '作成→端末に保存→2秒後に送信→もう一方に出る',
      r.length === 1 && r[0].version === 1 && shown.includes('X01') && /待ち|送信/.test(before),
      { badgeBeforeSend: before, rows: r.length, ms });
  }

  // P2: offline edit survives a reload, is sent once when back; a lost answer is resent without duplicates
  {
    await openFirst(pc);
    pc.net = 'down';
    await typeMemo(pc, 'オフラインで書いた');
    await pc.page.click('#ed-save');
    await waitBadge(pc, /端末に保存済み・送信待ち 1件/);
    const reason = await pc.page.textContent('#sync-reason');
    await pc.page.reload();
    await waitBadge(pc, /送信待ち 1件/);
    await openFirst(pc);
    const memoAfterReload = await pc.page.inputValue('#ed-memo');
    pc.net = 'ok';
    await syncClick(pc);
    await waitBadge(pc, /同期済み/);
    let r = await rows();
    const okA = r.length === 1 && r[0].version === 2 && r[0].body.memo === 'オフラインで書いた' && memoAfterReload === 'オフラインで書いた';
    record('P2a', '通信断で編集→再読み込みでも残る→復旧で1回だけ送られる', okA && /届きません|オフライン/.test(reason), { reason, memoAfterReload, version: r[0].version });

    pc.net = 'lost';
    await typeMemo(pc, '返事が届かない');
    await pc.page.click('#ed-save');
    await waitBadge(pc, /送信待ち/);
    await pc.page.waitForTimeout(300);
    pc.net = 'ok';
    await syncClick(pc);
    await waitBadge(pc, /同期済み/);
    r = await rows();
    const c = await conflictsRows();
    record('P2b', '返事だけ失われた保存の再送：重複・自分との競合なし',
      r.length === 1 && r[0].version === 3 && r[0].body.memo === '返事が届かない' && c.length === 0 && pc.lostCount > 0,
      { version: r[0].version, conflicts: c.length, lost: pc.lostCount });
  }

  // P3: both edit the same phrase -> conflict on both -> choose -> both follow
  {
    await syncClick(ipad);
    await waitBadge(ipad, /同期済み/);
    await openFirst(ipad);
    ipad.net = 'down';
    await typeMemo(ipad, 'iPadで直した');
    await ipad.page.click('#ed-save');
    await waitBadge(ipad, /送信待ち/);
    await typeMemo(pc, 'PCで直した');
    await pc.page.click('#ed-save');
    await waitBadge(pc, /同期済み/);
    ipad.net = 'ok';
    await syncClick(ipad);
    await waitBadge(ipad, /競合あり 1件/);
    await syncClick(pc);
    await waitBadge(pc, /競合あり 1件/);
    // The badge is drawn a moment before the comparison cards.
    await pc.page.waitForFunction(() => /iPadで直した/.test(document.querySelector('#conflicts').textContent), null, { timeout: 5000 }).catch(() => {});
    const sides = await pc.page.textContent('#conflicts');
    const both = sides.includes('PCで直した') && sides.includes('iPadで直した');
    const r1 = await rows();
    await pc.page.click('#conflicts [data-keep="conflict"]');
    await waitBadge(pc, /同期済み/);
    await syncClick(ipad);
    await waitBadge(ipad, /同期済み/);
    const r2 = await rows();
    const c = await conflictsRows();
    const ipadMemo = await ipad.page.inputValue('#ed-memo');
    record('P3', '競合→両方の端末で「競合あり」→両方の版を表示→選んだ版が両方に反映',
      both && r1[0].body.memo === 'PCで直した' && r2[0].body.memo === 'iPadで直した' && c.length === 1 && c[0].resolved && ipadMemo === 'iPadで直した',
      { cloudBefore: r1[0].body.memo, cloudAfter: r2[0].body.memo, ipadMemo, conflicts: c.length });
  }

  // P3b: a copy sent half-way through typing, then more typing -> only ONE open conflict
  {
    await syncClick(ipad);
    await waitBadge(ipad, /同期済み/);
    await openFirst(ipad);
    ipad.net = 'down';
    await typeMemo(ipad, 'iPadで途中');
    await ipad.page.click('#ed-save');                   // tried to send the half-typed memo
    await waitBadge(ipad, /送信待ち/);
    await typeMemo(ipad, 'iPadで途中から完成');
    await typeMemo(pc, 'PCが先に直した');
    await pc.page.click('#ed-save');
    await waitBadge(pc, /同期済み/);
    ipad.net = 'ok';
    await syncClick(ipad);
    await waitBadge(ipad, /競合あり 1件/);
    await ipad.page.waitForTimeout(500);
    const c = (await conflictsRows()).filter((x) => !['オフラインで書いた', 'iPadで直した'].includes(x.body.memo));
    const open = c.filter((x) => !x.resolved).map((x) => x.body.memo);
    const retired = c.filter((x) => x.resolved && x.resolution === 'current').map((x) => x.body.memo);
    const shown = await ipad.page.textContent('#conflicts');
    record('P3b', '打っている途中の版と打ち終わった版：競合の表示は1件（新しい版）、古い版はクラウドに残して片付け済み',
      open.length === 1 && open[0] === 'iPadで途中から完成' && retired.includes('iPadで途中') && shown.includes('iPadで途中から完成') && !shown.includes('iPadで途中<'),
      { open, retired });
    await ipad.page.click('#conflicts [data-keep="current"]');
    await waitBadge(ipad, /同期済み/);
    await syncClick(pc);
    await waitBadge(pc, /同期済み/);
  }

  // P4b: right after "Restore project" the API answers 404 PGRST202 for a while
  {
    pc.net = 'restoring';
    await typeMemo(pc, '再開中に書いた');
    await pc.page.click('#ed-save');
    await pc.page.waitForFunction(() => /再開している途中/.test(document.querySelector('#sync-reason').textContent));
    pc.net = 'ok';
    await syncClick(pc);
    await waitBadge(pc, /同期済み/);
    const r = await rows();
    record('P4b', '再開の途中（404 PGRST202）は「再開している途中」と表示し、準備ができたら送る', r.some((x) => x.body.memo === '再開中に書いた'));
  }

  // P4: paused project (HTTP 540) and unreachable -> reason shown, edits kept, sent after restore
  {
    pc.net = 'paused';
    await typeMemo(pc, '休止中に書いた');
    await pc.page.click('#ed-save');
    await waitBadge(pc, /送信待ち 1件/);
    await pc.page.waitForFunction(() => /休止/.test(document.querySelector('#sync-reason').textContent));
    const reasonPaused = await pc.page.textContent('#sync-reason');
    await pc.page.reload();
    await waitBadge(pc, /送信待ち 1件/);
    await pc.page.selectOption('#fixture', 'X03');
    await pc.page.click('#btn-new');                     // a new phrase during the pause
    await waitBadge(pc, /送信待ち 2件/);
    pc.net = 'ok';
    await syncClick(pc);
    await waitBadge(pc, /同期済み/);
    const r = await rows();
    const log = await pc.page.evaluate(() => JSON.parse(localStorage.getItem('poc10.log') || '[]'));
    const rec = log.filter((x) => x.id === 'recovered').pop();
    record('P4', '休止（540）：理由を表示、再読み込みしても残る、復旧後に自動で送る',
      /休止/.test(reasonPaused) && /HTTP 540/.test(reasonPaused) && r.length === 2 && r.some((x) => x.body.memo === '休止中に書いた') && rec && rec.pass,
      { reasonPaused: reasonPaused.slice(0, 60), rows: r.length, recovered: rec && rec.detail });
  }

  // P5: old app (v1) leaves unsent edits; the updated app (v2) keeps and sends them
  {
    const tab = await newDevice('PC Chrome（更新テスト）');
    await tab.page.goto(base + 'v1/');
    await waitBadge(tab, /同期済み/);
    const v1Build = await tab.page.textContent('#build');
    tab.net = 'down';
    await tab.page.selectOption('#fixture', 'X05');
    await tab.page.click('#btn-new');
    await typeMemo(tab, 'v1で書いて未送信');
    await waitBadge(tab, /送信待ち 1件/);
    await tab.page.goto(base + 'v2/');
    await waitBadge(tab, /送信待ち 1件/);
    const v2Build = await tab.page.textContent('#build');
    const upgraded = await tab.page.evaluate(async () => {
      const dbs = await indexedDB.databases();
      const info = dbs.find((d) => d.name.startsWith('jpl-poc10-'));
      return info ? info.version : null;
    });
    tab.net = 'ok';
    await syncClick(tab);
    await waitBadge(tab, /同期済み/);
    const r = await rows();
    const sent = r.find((x) => x.body.memo === 'v1で書いて未送信');
    // Going back to the old app (e.g. a cached old page) must not lose anything either.
    await tab.page.goto(base + 'v1/');
    await waitBadge(tab, /同期済み|DB/);
    const backList = await tab.page.textContent('#list');
    const backReason = await tab.page.evaluate(() => { const e = document.querySelector('#sync-reason'); return e.hidden ? '' : e.textContent; });
    record('P5', '旧版（v1）の未送信の編集が、新版（v2、DBの形2）でも残り送られる。旧版に戻っても消えない',
      /v1/.test(v1Build) && /v2/.test(v2Build) && upgraded >= 20 && !!sent && r.length === 3 && backList.includes('X05'),
      { idbVersion: upgraded, rows: r.length, backToV1: backReason || 'v1でもそのまま開けた' });
    await tab.ctx.close();
  }

  // P6: layout at 390 px and 1024 px, no horizontal scroll; no console errors
  {
    const out = {};
    for (const w of [390, 1024]) {
      const d = await newDevice(`幅${w}`, { width: w, height: 800 });
      await d.page.goto(base + 'v2/');
      await waitBadge(d, /同期|競合/);
      await openFirst(d);
      out[w] = await d.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      fs.mkdirSync(path.join(root, 'evidence'), { recursive: true });
      await d.page.screenshot({ path: path.join(root, 'evidence', `page-${w}.png`), fullPage: false });
      await d.ctx.close();
    }
    record('P6', '幅390 px・1024 pxで横にはみ出さない、コンソールのエラーなし', out[390] <= 0 && out[1024] <= 0 && consoleErrors.length === 0, { overflow: out, consoleErrors });
  }
} catch (e) {
  record('ERR', '実行エラー', false, String(e && e.stack || e).slice(0, 600));
} finally {
  await browser.close();
  await pool.end();
  await admin.end();
  server.close();
}

const pass = results.length >= 9 && results.every((r) => r.pass);
fs.mkdirSync(path.join(root, 'evidence'), { recursive: true });
fs.writeFileSync(path.join(root, 'evidence', 'page-auto.json'), JSON.stringify({ generatedAt: new Date().toISOString(), overall: pass ? 'pass' : 'fail', results }, null, 2) + '\n');
console.log('overall:', pass ? 'pass' : 'fail');
process.exit(pass ? 0 : 1);
