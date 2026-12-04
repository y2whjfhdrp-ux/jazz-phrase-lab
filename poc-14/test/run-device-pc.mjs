// POC-14 PC-side device checks, automated (agreed with the user on 2026-12-04).
// A browser driven by Playwright does what the person would do on the PC (Device_Check_Guide M1, M2, M4, M5, M6),
// takes screenshots, and keeps the files it saves. An iPad-sized touch screen is imitated for the layout and taps.
//   M1 the page's own "run all checks" button
//   M2 tap a note -> ▲ -> overwrite -> temporary transposition -> analysis table -> play
//   M4 analysis PDF of X02 and TD26 -> each page to PNG (pdftoppm)
//   M5 exported .mxl -> MuseScore (MuseScore 3.2.3 from Ubuntu in the cloud, command line) -> PNG
//   M6 see test/run-perf.mjs
// Limits: this is Chromium, not Safari (WebKit), and the cloud is not signed in to Google (no real Supabase sync).
// Usage: node poc-14/test/run-device-pc.mjs     -> poc-14/evidence/pc/
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { serve } from './serve.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'evidence', 'pc');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const server = await serve(0);
const base = `http://localhost:${server.address().port}/index.html?offline`;
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const checks = [];
const record = (id, label, pass, detail = '') => { checks.push({ id, label, pass, detail }); console.log(pass ? 'ok ' : 'NG ', id, label, detail); };
const shot = async (page, name, opts = {}) => { await page.screenshot({ path: path.join(out, name), ...opts }); return name; };
const has = (cmd) => { try { execFileSync('which', [cmd]); return true; } catch { return false; } };
// click / tap on the note head itself, the way a person aims (the empty area of the <g> belongs to the svg)
async function hitNote(page, id, touch = false) {
  const head = page.locator(`#score #vf-ev-${id} .vf-notehead`).first();
  await head.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const b = await head.boundingBox();
  if (touch) await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  else await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}

// ---------- PC (Chrome-sized window) ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}&open=X01`);
  await page.waitForFunction(() => window.__ready);
  await shot(page, 'M2-1-X01-open.png');

  // M1: the button a person presses
  await page.click('#b-auto');
  await page.waitForFunction(() => /項目、不合格/.test(document.getElementById('auto-msg').textContent) || /止まりました/.test(document.getElementById('auto-msg').textContent), null, { timeout: 600000 });
  const msg = await page.locator('#auto-msg').textContent();
  const failed = Number((/不合格(\d+)/.exec(msg) || [])[1]);
  record('M1', '自動検査（ボタンから）', failed === 0, msg);
  await page.locator('#results').scrollIntoViewIfNeeded();
  await shot(page, 'M1-results.png', { fullPage: true });

  // M2: edit, transpose, analysis, play on X01
  await page.evaluate(() => window.scrollTo(0, 0));
  const ids = await page.evaluate(() => window.__poc14.state.score.events.filter((e) => e.pitch).map((e) => e.id));
  const pitchOf = (id) => page.evaluate((i) => { const e = window.__poc14.state.score.events.find((x) => x.id === i); return e && e.pitch ? window.PocEdit.token(e.pitch) : null; }, id);
  const target = ids[3];
  const p0 = await pitchOf(target);
  await hitNote(page, target);
  await page.click('#b-up');
  const p1 = await pitchOf(target);
  await shot(page, 'M2-2-raise.png');
  record('M2', '音をクリックして▲で半音上げる', p0 !== p1, `${target}: ${p0} → ${p1}`);
  await page.selectOption('#len', '480');
  await hitNote(page, ids[6]);
  await page.click('#b-over');
  const okScore = await page.evaluate(() => window.PocEdit.check(window.__poc14.state.score));
  await shot(page, 'M2-3-overwrite.png');
  record('M2', '8分で上書きしても楽譜が正しい形のまま', okScore.length === 0, okScore.join(' / '));
  const edited = await page.evaluate(() => JSON.stringify(window.__poc14.state.score));
  await page.selectOption('#tr', '2');
  await page.check('#sw-an');
  await shot(page, 'M2-4-transpose-analysis.png', { fullPage: true });
  const sameAfterTr = edited === await page.evaluate(() => JSON.stringify(window.__poc14.state.score));
  const degrees = await page.evaluate(() => { const s = window.__poc14.state.score; const a = window.PocAnalysis.analyze(s); const v = window.PocAnalysis.analyzeView(s, window.PocTranspose.transpose(s, { semis: 2 }).score); return a.notes.every((n, i) => n.keyDegree === v.notes[i].keyDegree && n.chordSimple === v.notes[i].chordSimple); });
  record('M2', '一時移調（+2）で正本は不変、分析は正本の度数', sameAfterTr && degrees, `表の行数 ${await page.locator('#analysis tr').count()}`);
  await page.click('#b-play');
  await page.waitForFunction(() => /再生中|できません/.test(document.getElementById('out-msg').textContent), null, { timeout: 60000 });
  const playMsg = await page.locator('#out-msg').textContent();
  const playStart = await page.evaluate(() => window.__poc14.perf.playStart);
  await page.waitForTimeout(1500);
  await shot(page, 'M2-5-playing.png');
  record('M2', '再生が始まる（音は耳で確かめられないので、開始と発音予約だけ）', /再生中/.test(playMsg) && playStart < 300, `開始まで ${Math.round(playStart)} ms（目標300 ms以内）`);
  await page.click('#b-stop');
  await page.selectOption('#tr', '0');

  // M5 inputs: the edited X01 as .mxl
  const [mx1] = await Promise.all([page.waitForEvent('download'), page.click('#b-mxl')]);
  await mx1.saveAs(path.join(out, 'X01_edited_POC14.mxl'));

  // M4: PDFs (treble clef pieces) + the bass-clef refusal
  for (const id of ['X02', 'TD26']) {
    await page.selectOption('#fixture', id);
    await page.waitForFunction((x) => window.__poc14.state.entry.id === x, id);
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('#b-pdf')]);
    const file = path.join(out, `${id}_analysis_B.pdf`);
    await dl.saveAs(file);
    let pages = 0;
    if (has('pdftoppm')) { execFileSync('pdftoppm', ['-png', '-r', '110', file, path.join(out, `M4-${id}`)]); pages = fs.readdirSync(out).filter((f) => f.startsWith(`M4-${id}`)).length; }
    record('M4', `${id}の分析付きPDF`, fs.statSync(file).size > 10000 && pages > 0, `${Math.round(fs.statSync(file).size / 1024)} KB、${pages}ページ（画像 M4-${id}-*.png）`);
    const [mx] = await Promise.all([page.waitForEvent('download'), page.click('#b-mxl')]);
    await mx.saveAs(path.join(out, `${id}_POC14.mxl`));
  }
  await page.selectOption('#fixture', 'X01');
  await page.waitForFunction(() => window.__poc14.state.entry.id === 'X01');
  await page.click('#b-pdf');
  await page.waitForFunction(() => /PDFにできません|PDF /.test(document.getElementById('out-msg').textContent), null, { timeout: 30000 });
  record('M4', 'ヘ音記号のX01は理由を出して止める', /ヘ音記号/.test(await page.locator('#out-msg').textContent()), await page.locator('#out-msg').textContent());
  const [mx0] = await Promise.all([page.waitForEvent('download'), page.click('#b-mxl')]);
  await mx0.saveAs(path.join(out, 'X01_POC14.mxl'));
  record('PC', 'ページのエラーなし', errors.length === 0, errors.join(' / '));
  await ctx.close();
}

// ---------- M5: open the exported files in MuseScore (command line) ----------
const ms = ['mscore3', 'mscore', 'musescore3'].find(has);
if (ms) {
  const version = execFileSync(ms, ['--version'], { env: { ...process.env, QT_QPA_PLATFORM: 'offscreen' } }).toString().trim().split('\n').pop();
  for (const f of ['X01_POC14.mxl', 'X01_edited_POC14.mxl', 'X02_POC14.mxl', 'TD26_POC14.mxl']) {
    const png = path.join(out, 'M5-' + f.replace('.mxl', '.png'));
    try {
      execFileSync(ms, ['-o', png, path.join(out, f)], { env: { ...process.env, QT_QPA_PLATFORM: 'offscreen' }, stdio: 'pipe', timeout: 60000 });
      const made = fs.readdirSync(out).filter((x) => x.startsWith(path.basename(png, '.png')));
      record('M5', `${f}をMuseScoreで開ける`, made.length > 0, `${version}、${made.join('・')}`);
    } catch (e) { record('M5', `${f}をMuseScoreで開ける`, false, String(e.stderr || e.message).slice(0, 200)); }
  }
} else record('M5', 'MuseScoreで開く', null, 'このクラウドにMuseScoreがない（利用者の確認に残す）');

// ---------- iPad-sized touch screen (layout and taps only; the engine is still Chromium) ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 1024 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}&open=X01`);
  await page.waitForFunction(() => window.__ready);
  const ids = await page.evaluate(() => window.__poc14.state.score.events.filter((e) => e.pitch).map((e) => e.id));
  await hitNote(page, ids[2], true);
  const sel = await page.evaluate(() => window.__poc14.state.sel);
  await page.tap('#b-down');
  await shot(page, 'iPad-landscape-tap.png');
  record('iPad風', '横向き13インチ相当：指のタップで音を選び▼', sel === ids[2], `選んだ音 ${sel}`);
  const small = await page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 44).map((b) => b.textContent.trim()));
  record('iPad風', 'ボタンの高さが44 px以上（指で押せる大きさ）', small.length === 0, small.join(' '));
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  record('iPad風', '横にはみ出さない', !overflow);
  await page.setViewportSize({ width: 1024, height: 1366 });
  await page.waitForTimeout(300);
  await shot(page, 'iPad-portrait.png');
  record('iPad風', '縦向きでもはみ出さない', !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)));
  record('iPad風', 'ページのエラーなし', errors.length === 0, errors.join(' / '));
  await ctx.close();
}

fs.writeFileSync(path.join(out, 'results-pc.json'), JSON.stringify({ at: new Date().toISOString(), browser: `Chromium ${browser.version()}`, checks }, null, 1));
await browser.close(); server.close();
const bad = checks.filter((c) => c.pass === false);
console.log(bad.length ? `${bad.length} NG` : 'ALL PASS');
process.exit(bad.length ? 1 : 0);
