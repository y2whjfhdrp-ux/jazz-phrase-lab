// POC-07 checks in Chromium (Playwright), spec §8 step 2.
// 1) Reads X01–X05 (POC-04) and T01–T03 (POC-05, transposing instruments) with the app's own reader and saves the
//    scores to fixtures/musicxml-scores.json, so that `npm test` checks them too (spec §5.4).
// 2) Runs the page: self-check, layer switches (FR-AN-07, 08), changing the analysis key of a measure (FR-AN-06),
//    transposed view, timing. Writes evidence/results-browser.json.
// Usage: cd poc-07 && node test/run-browser.mjs && npm test
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = dirname(fileURLToPath(import.meta.url));
const poc = join(here, '..'), repo = join(poc, '..');
execFileSync(process.execPath, [join(here, 'make-cases.mjs')], { stdio: 'inherit' });

const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  try { const p = join(repo, decodeURIComponent(new URL(req.url, 'http://x').pathname)); res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }); res.end(await readFile(p)); }
  catch { res.writeHead(404); res.end(); }
}).listen(0);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1180, height: 820 } });
const errors = []; page.on('pageerror', e => errors.push(e.message));
await page.goto(`http://localhost:${server.address().port}/poc-07/index.html`);
await page.waitForFunction(() => document.querySelectorAll('#sample option').length > 8);

const out = { date: new Date().toISOString(), browser: `Chromium ${browser.version()}`, musicxml: [], checks: {} };

// 1) read the MusicXML files
const files = [['X01', 'poc-04/fixtures/musescore/X01.musicxml'], ['X02', 'poc-04/fixtures/musescore/X02.musicxml'], ['X03', 'poc-04/fixtures/musescore/X03.musicxml'],
  ['X04', 'poc-04/fixtures/musescore/X04.musicxml'], ['X05', 'poc-04/fixtures/musescore/X05.musicxml'],
  ['T01', 'poc-05/fixtures/musescore/T01.musicxml'], ['T02', 'poc-05/fixtures/musescore/T02.musicxml'], ['T03', 'poc-05/fixtures/musescore/T03.musicxml']];
const scores = await page.evaluate(async files => {
  const out = {};
  for (const [id, p] of files) {
    const r = await fetch('/' + p);
    const res = window.PocConcert.readConcert(p.split('/').pop(), new Uint8Array(await r.arrayBuffer()));
    out[id] = { score: window.PocTranspose.withKeys(res.score), concert: res.concert ? res.concert.message : null };
  }
  return out;
}, files);
const forNode = {};
for (const [id, v] of Object.entries(scores)) {
  forNode[id] = v.score;
  out.musicxml.push({ id, notes: v.score.events.filter(e => e.pitch).length, chords: v.score.chords.length, analysisKeys: v.score.analysisKeys.length, concert: v.concert });
}
await writeFile(join(poc, 'fixtures', 'musicxml-scores.json'), JSON.stringify(forNode) + '\n');

// 2a) self-check on the page (same as the iPad run)
await page.click('#check');
await page.waitForSelector('#checkOut p');
out.checks.selfCheck = await page.evaluate(() => window.PocApp.selfCheck());

// 2b) analysis of each file in the page: analysed counts and timing
out.checks.pageAnalysis = await page.evaluate(async files => {
  const res = [];
  for (const [id, p] of files) {
    const r = await fetch('/' + p);
    const s = window.PocTranspose.withKeys(window.PocConcert.readConcert(p.split('/').pop(), new Uint8Array(await r.arrayBuffer())).score);
    const times = [];
    let a;
    for (let i = 0; i < 50; i++) { const t = performance.now(); a = window.PocAnalysis.analyze(s); times.push(performance.now() - t); }
    times.sort((x, y) => x - y);
    res.push({ id, bars: s.measures.length, notes: a.notes.length, withChord: a.notes.filter(n => n.chordSimple !== null).length,
      withKey: a.notes.filter(n => n.keyDegree !== null).length, numerals: a.chords.filter(c => c.roman).length, medianMs: +times[25].toFixed(3), maxMs: +times[49].toFixed(3) });
  }
  return res;
}, files);

// 2c) layer switches: X01 (POC-04 MuseScore score)
await page.selectOption('#sample', { label: 'X01' });
await page.waitForSelector('#out table');
const visible = () => page.evaluate(() => {
  const vis = sel => [...document.querySelectorAll('#out ' + sel)].filter(e => e.offsetParent !== null).length;
  return { chord: vis('.lc'), key: vis('.lk'), roman: vis('.rn'), firstChordLayer: document.querySelector('#out .lc')?.textContent };
});
const layers = [];
layers.push({ state: 'all on (simple)', ...(await visible()) });
await page.uncheck('#showC'); layers.push({ state: 'chord off', ...(await visible()) });
await page.uncheck('#showK'); layers.push({ state: 'chord, key off', ...(await visible()) });
await page.uncheck('#showR'); layers.push({ state: 'all off', ...(await visible()) });
await page.check('#showC'); await page.check('#showK'); await page.check('#showR');
await page.check('input[name=cmode][value=tension]'); layers.push({ state: 'all on (tension)', ...(await visible()) });
const tensionLabels = await page.evaluate(() => [...document.querySelectorAll('#out .lc')].map(e => e.textContent));
await page.check('input[name=cmode][value=simple]');
const simpleLabels = await page.evaluate(() => [...document.querySelectorAll('#out .lc')].map(e => e.textContent));
const n = layers[0].chord;
const okLayers = layers[1].chord === 0 && layers[1].key === n && layers[1].roman === layers[0].roman && layers[2].key === 0 && layers[2].roman === layers[0].roman &&
  layers[3].roman === 0 && layers[4].chord === n && layers[4].key === n && layers[4].roman === layers[0].roman;
out.checks.layers = { pass: okLayers && tensionLabels.some((t, i) => t !== simpleLabels[i]), steps: layers, tensionDiffers: tensionLabels.filter((t, i) => t !== simpleLabels[i]).length };

// 2d) FR-AN-06: set the analysis key of bar 2 of A07's source (P04) and see the degrees follow
await page.selectOption('#sample', { value: 'case:A01' });
await page.waitForSelector('#out table');
const before = await page.evaluate(() => [...document.querySelectorAll('#out .lk')].map(e => e.textContent));
await page.selectOption('select.akey[data-bar="0"]', 'Gm');
const after = await page.evaluate(() => [...document.querySelectorAll('#out .lk')].map(e => e.textContent));
const romanAfter = await page.evaluate(() => [...document.querySelectorAll('#out .rn')].map(e => e.textContent));
out.checks.analysisKeyChange = { pass: JSON.stringify(after) === JSON.stringify(['3', '5', '♭7', '♭2']) && romanAfter[0] === 'I7', before, after, romanAfter };

// 2e) transposed view keeps the degrees (X04 to G♭ and C♯)
await page.selectOption('#sample', { label: 'X04' });
await page.waitForSelector('#out table');
const labels = () => page.evaluate(() => [...document.querySelectorAll('#out .lc, #out .lk, #out .rn')].map(e => e.textContent));
const orig = await labels();
const trans = {};
for (const k of ['Gb', 'C#']) { await page.selectOption('#key', k); trans[k] = await labels(); }
out.checks.transposedView = { labels: orig.length, differing: Object.fromEntries(Object.entries(trans).map(([k, v]) => [k, v.filter((x, i) => x !== orig[i]).length])) };

await page.selectOption('#key', '');
await page.screenshot({ path: join(poc, 'evidence', 'page-X04.png'), fullPage: true });
out.errors = errors;
await mkdir(join(poc, 'evidence'), { recursive: true });
await writeFile(join(poc, 'evidence', 'results-browser.json'), JSON.stringify(out, null, 2) + '\n');
await browser.close(); server.close();
console.log(JSON.stringify({ selfCheck: { pass: out.checks.selfCheck.pass, points: out.checks.selfCheck.points }, layers: out.checks.layers.pass, keyChange: out.checks.analysisKeyChange.pass, transposed: out.checks.transposedView, errors }, null, 1));
