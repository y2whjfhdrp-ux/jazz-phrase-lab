// POC-09 smoke test of the check page (app/) in Chromium, with a fake Supabase.
// It checks the page's own logic, not Supabase: the real access control is
// tested by run-rls.mjs, and on the real service by the user (R1-R10).
//  P1 no config -> warning, buttons disabled
//  P2 returning from a cancelled Google login -> friendly Japanese message, URL cleaned
//  P3 deny test when the fake server refuses everything -> recorded as pass
//  P4 deny test when the fake server leaks rows -> recorded as FAIL (sensitivity)
//  P5 phone width (390px) has no horizontal scroll; no console errors in P1-P4
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, '..', 'app');
const FAKE = 'https://fakeproject.supabase.test';

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  const file = path.join(appDir, p === '/' ? 'index.html' : p);
  if (!file.startsWith(appDir) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
  res.end(fs.readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const results = [];
const record = (id, what, pass, detail = '') => { results.push({ id, what, pass, detail }); console.log(`${pass ? 'ok ' : 'NG '} ${id} ${what} ${detail}`); };

const browser = await chromium.launch();
const consoleErrors = [];

async function newPage({ configured, backend, width = 1000 }) {
  const ctx = await browser.newContext({ viewport: { width, height: 800 } });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push(String(e)));
  if (configured) {
    await page.route('**/config.js', (route) => route.fulfill({
      contentType: 'text/javascript',
      body: `window.POC09_CONFIG = { url: '${FAKE}', publishableKey: 'sb_publishable_fake' };`,
    }));
  }
  await page.route(`${FAKE}/**`, (route) => backend(route));
  return { ctx, page };
}

// Fake that refuses everything like the real RLS does for a signed-out user.
const refuseAll = (route) => {
  const url = route.request().url();
  if (url.includes('/rest/v1/')) {
    return route.fulfill({ status: 401, contentType: 'application/json',
      body: JSON.stringify({ code: '42501', message: 'permission denied for table poc09_items' }) });
  }
  return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
};
// Fake with a hole: returns a row for every request.
const leakAll = (route) => {
  const url = route.request().url();
  if (url.includes('/rest/v1/')) {
    return route.fulfill({ status: 200, contentType: 'application/json',
      body: JSON.stringify([{ id: '1', owner_id: 'someone', title: 'secret' }]) });
  }
  return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
};

try {
  // P1
  {
    const { ctx, page } = await newPage({ configured: false, backend: refuseAll });
    await page.goto(base);
    const warn = await page.isVisible('#config-warning');
    const disabled = await page.isDisabled('#btn-login') && await page.isDisabled('#btn-deny');
    record('P1', '設定なしで警告とボタン無効', warn && disabled);
    await ctx.close();
  }
  // P2
  {
    const { ctx, page } = await newPage({ configured: true, backend: refuseAll });
    await page.goto(base + '?error=access_denied&error_code=access_denied&error_description=The+user+cancelled');
    await page.waitForSelector('#auth-error:not([hidden])');
    const text = await page.textContent('#auth-error');
    await page.waitForFunction(() => location.search === '');
    record('P2', 'キャンセル時の説明とURLの掃除', text.includes('キャンセル'), text);
    await ctx.close();
  }
  // P3
  {
    const { ctx, page } = await newPage({ configured: true, backend: refuseAll });
    await page.goto(base);
    await page.waitForFunction(() => document.getElementById('st-state').textContent === '未ログイン');
    await page.click('#btn-deny');
    await page.waitForSelector('#log li');
    const first = await page.textContent('#log li');
    record('P3', '全部拒否される相手なら拒否テストは合格', first.includes('R6') && first.includes('合格') && !first.includes('不合格'), first.split('\n')[0]);
    await ctx.close();
  }
  // P4
  {
    const { ctx, page } = await newPage({ configured: true, backend: leakAll });
    await page.goto(base);
    await page.waitForFunction(() => document.getElementById('st-state').textContent === '未ログイン');
    await page.click('#btn-deny');
    await page.waitForSelector('#log li');
    const first = await page.textContent('#log li');
    record('P4', 'データが漏れる相手なら拒否テストは不合格（感度）', first.includes('不合格'));
    await ctx.close();
  }
  // P5
  {
    const { ctx, page } = await newPage({ configured: true, backend: refuseAll, width: 390 });
    await page.goto(base);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    record('P5', '幅390pxで横スクロールなし', over <= 0, `はみ出し ${over}px`);
    await ctx.close();
  }
  record('P6', 'コンソールのエラーなし', consoleErrors.length === 0, consoleErrors.join(' | '));
} finally {
  await browser.close();
  server.close();
}

const pass = results.every((r) => r.pass);
fs.mkdirSync(path.resolve(here, '..', 'evidence'), { recursive: true });
fs.writeFileSync(path.resolve(here, '..', 'evidence', 'page-auto.json'),
  JSON.stringify({ generatedAt: new Date().toISOString(), overall: pass ? 'pass' : 'fail', results }, null, 2) + '\n');
console.log('overall:', pass ? 'pass' : 'fail');
process.exit(pass ? 0 : 1);
