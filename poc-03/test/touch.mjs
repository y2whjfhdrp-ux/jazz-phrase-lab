// Emulated-touch run of the POC-03 page in Chromium (Playwright).
// Usage: node poc-03/test/touch.mjs [outDir]   (serves poc-03 itself on a free port)
// Taps arrive as real touch events (CDP Input.dispatchTouchEvent), so the page's
// Pointer Events path, touch-action and native scrolling are exercised. Finger
// accuracy is NOT measured here; that is the iPad run.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2] || join(root, 'evidence', 'emulation');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = createServer(async (req, res) => {
  try { const p = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname.replace(/\/$/, '/index.html'))); res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }); res.end(await readFile(p)); }
  catch { res.writeHead(404); res.end(); }
}).listen(0);
const url = `http://localhost:${server.address().port}/`;

let seed = 11; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const browser = await chromium.launch();
// iPad Air 13" landscape in Safari: about 1366 x 950 CSS px of page, DPR 2.
const ctx = await browser.newContext({ viewport: { width: 1366, height: 950 }, deviceScaleFactor: 1, hasTouch: true, isMobile: false });
const page = await ctx.newPage();
const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const cdp = await ctx.newCDPSession(page);
const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y]) => ({ x, y })) });
async function tap(x, y) { await touch('touchStart', [[x, y]]); await page.waitForTimeout(40); await touch('touchEnd', []); }
async function swipe(x, y, dx, dy, steps = 12) {
  await touch('touchStart', [[x, y]]);
  for (let i = 1; i <= steps; i++) { await touch('touchMove', [[x + dx * i / steps, y + dy * i / steps]]); await page.waitForTimeout(16); }
  await touch('touchEnd', []); await settle();
}
// Wait for momentum scrolling to stop: a tap during momentum only stops the scroll (by design).
async function settle() {
  let last = '';
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(120);
    const now = await page.evaluate(() => { const p = document.querySelector('#port'); return p.scrollLeft + ',' + p.scrollTop; });
    if (now === last) { await page.waitForTimeout(350); return; } last = now;
  }
}
await page.goto(url); await page.waitForFunction(() => window.JPL?.ready);
let port; const portRect = () => page.evaluate(() => { const r = document.querySelector('#port').getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; });

// 1) 100 placement tasks: tap inside 60% of the tolerance around each target.
await page.click('#panel summary'); if (!process.env.SKIP_TASKS) await page.click('#taskStart'); else await page.evaluate(() => { JPL.trial.index = 100; });
const shots = []; let lastPt;
for (let i = process.env.SKIP_TASKS ? 100 : 0; i < 100; i++) {
  await page.waitForFunction(n => JPL.trial.index === n, i, { timeout: 5000 }).catch(async e => { console.log("stuck", i, lastPt, port, await page.evaluate(() => ({ idx: JPL.trial.index, t: JPL.trial.tasks[JPL.trial.index], log: JPL.log.slice(-4), sc: [document.querySelector('#port').scrollLeft, document.querySelector('#port').scrollTop], pt: JPL.trial.targetPoint() }))); throw e; });
  port = await portRect();
  let pt = await page.evaluate(() => JPL.trial.targetPoint());
  let guard = 0;
  while ((pt.x < port.left + 40 || pt.x > port.right - 40 || pt.y < port.top + 40 || pt.y > port.bottom - 40) && guard++ < 10) {
    const cx = (port.left + port.right) / 2, cy = (port.top + port.bottom) / 2;
    const needX = pt.x < port.left + 40 || pt.x > port.right - 40, needY = pt.y < port.top + 40 || pt.y > port.bottom - 40;
    // One axis per swipe: diagonal swipes get rail-locked to the dominant axis.
    const dx = needX ? Math.max(-900, Math.min(900, pt.x - cx)) : 0, dy = needX ? 0 : Math.max(-300, Math.min(300, pt.y - cy));
    await swipe(cx + dx / 2, cy + dy / 2, -dx, -dy);
    pt = await page.evaluate(() => JPL.trial.targetPoint());
  }
  await settle(); pt = await page.evaluate(() => JPL.trial.targetPoint());
  const tol = await page.evaluate(() => JPL.trial.targetTolerance());
  const jx = (rnd() * 2 - 1) * tol.x * 0.6, jy = (rnd() * 2 - 1) * tol.y * 0.6;
  if ([0, 40, 60, 80].includes(i)) { await page.screenshot({ path: join(out, `task-${i + 1}.png`) }); shots.push(`task-${i + 1}.png`); }
  lastPt = [pt.x + jx, pt.y + jy, guard]; await tap(pt.x + jx, pt.y + jy);
}
await page.waitForFunction(() => JPL.trial.index >= 100); await page.waitForTimeout(1700);

// 2) Scroll test: 10 horizontal swipes in single-line mode, 10 vertical in wrap mode.
await page.evaluate(() => { document.querySelector('#scrollStart').click(); }); port = await portRect();
for (let i = 0; i < 20; i++) {
  const phase = await page.evaluate(() => JPL.trial.scroll?.phase);
  if (!phase) break;
  const y = port.top + 130, x = (port.left + port.right) / 2;
  if (phase === 'line') await swipe(x, y, i % 2 ? 500 : -500, 0); else await swipe(x, port.top + 250, 0, i % 2 ? 250 : -250);
  await page.waitForTimeout(450);
}
const result = await page.evaluate(() => JPL.trial.resultJson());

// 3) Scripted editing checks through the UI (functional, not timing).
const fx = await page.evaluate(async () => {
  const M = JPLModel, out = [], sleep = ms => new Promise(r => setTimeout(r, ms));
  const view = () => JPL.score.notes.map(n => n.pitch + '@' + n.at + '+' + n.len).join(' ');
  JPL.load(M.create({ meters: ['4/4', '4/4'], notes: [['C4', 960], ['D4', 960], ['E4', 960], ['F4', 960]] }));
  document.querySelector('[data-edit="insert"]').click(); document.querySelector('[data-len="480"]').click();
  JPL.ui.cursor = 960; await JPL.enter(960, 'G4', performance.now(), { source: 'script' });
  out.push(['F02 insert re-bars', view(), JPL.layout.glyphs.filter(g => g.id === JPL.score.notes[4].id).length === 2]);
  document.querySelector('#undo').click(); await sleep(60); out.push(['F07 undo', view()]);
  document.querySelector('#redo').click(); await sleep(60); out.push(['F07 redo', view()]);
  return out;
});
// 4) Hold-and-slide pitch adjustment: hold 350 ms, slide 30 px down = 2 steps lower (B4 -> G4), no scrolling.
const slide = await (async () => {
  await page.evaluate(() => { JPL.load(JPLModel.create({ meters: Array(16).fill('4/4') })); JPL.ui.zoom = 1; JPL.ui.layout = 'wrap'; JPL.ui.edit = 'overwrite'; JPL.ui.tool = 'input'; JPL.ui.len = 960; JPL.redraw(); });
  const p = await page.evaluate(() => { const L = JPL.layout, b = L.bars[1]; return L.toClient(L.xForTick(b, 4800), L.yForStep(b, 4)); });
  const before = await page.evaluate(() => [document.querySelector('#port').scrollLeft, document.querySelector('#port').scrollTop]);
  await touch('touchStart', [[p.x, p.y]]); await page.waitForTimeout(350);
  for (let i = 1; i <= 10; i++) { await touch('touchMove', [[p.x, p.y + 3 * i]]); await page.waitForTimeout(16); }
  const label = await page.evaluate(() => document.querySelector('#ghostLabel').textContent);
  await page.screenshot({ path: join(out, 'slide-adjust.png') });
  await touch('touchEnd', []); await page.waitForTimeout(150);
  return await page.evaluate((before) => { const n = JPL.score.notes.find(x => x.at === 4800); const port = document.querySelector('#port'); return { pitch: n?.pitch, expected: 'G4', scrollUnchanged: port.scrollLeft === before[0] && port.scrollTop === before[1], tap: JPL.log.at(-1).tap }; }, before).then(r => ({ ...r, label }));
})();
fx.push(['slide adjust', slide]);
await page.evaluate(() => { document.querySelector('#panel').open = false; JPL.ui.zoom = 1.5; JPL.ui.layout = 'wrap'; JPL.redraw(); }); await page.waitForTimeout(200);
await page.screenshot({ path: join(out, 'insert-150.png') });
await mkdir(out, { recursive: true });
await writeFile(join(out, 'results.json'), JSON.stringify({ ...result, emulation: { viewport: '1366x950', jitter: '±60% of half spacing', errors, functional: fx } }, null, 1));
console.log(JSON.stringify({ summary: result.summary, errors, functional: fx }, null, 1));
await browser.close(); server.close();
