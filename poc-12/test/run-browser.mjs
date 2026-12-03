// POC-12 automatic verification in Chromium (Playwright): spec §5 C1-C8 for both methods, plus sensitivity checks.
// Method A uses page.pdf() (Chrome's print engine) after the page has placed the print sheets; method B runs in the page.
// Usage: cd poc-12 && npm install && node test/run-browser.mjs
// Writes evidence/results-chromium.json and sample PDFs to evidence/pdf/.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = dirname(fileURLToPath(import.meta.url)), poc = join(here, '..');

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.ttf': 'font/ttf', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  try { const p = join(poc, decodeURIComponent(new URL(req.url, 'http://x').pathname)); const d = await readFile(p); res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }); res.end(d); }
  catch { res.writeHead(404); res.end(); }
}).listen(0);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = []; page.on('pageerror', e => errors.push(e.message));
await page.goto(`http://localhost:${server.address().port}/index.html`);
await page.waitForFunction(() => window.Poc12?.ready, null, { timeout: 120000 });

const FIX = ['P01', 'P02', 'P03', 'P04', 'P05'], VAR = ['score', 'analysis-all', 'analysis-key'];
const SAMPLES = new Set(['P01/analysis-all', 'P02/score', 'P03/analysis-all', 'P04/analysis-key', 'P05/analysis-all']);
await mkdir(join(poc, 'evidence', 'pdf'), { recursive: true });
const out = { version: 'POC-12 v0.1', date: new Date().toISOString(), browser: `Chromium ${browser.version()}`, cases: [], sensitivity: [], timing: {}, errors };
const slim = r => ({ ok: r.ok, pages: r.pages, checks: r.checks, copyText: r.copyText, badBands: r.badBands, extras: r.extras, ink: r.ink?.map(i => ({ page: i.page, refInk: i.refInk, missingInk: i.missingInk, badTileCount: i.badTileCount, outside: i.outside.n ?? i.outside })) });

for (const fx of FIX) for (const v of VAR) {
  // B
  const b = await page.evaluate(async ([fx, v]) => { const x = await Poc12.runB(fx, v); window.__lastB = x.out.bytes; return x.rec; }, [fx, v]);
  if (SAMPLES.has(`${fx}/${v}`)) await writeFile(join(poc, 'evidence', 'pdf', `${fx}_${v}_B.pdf`), Buffer.from(await page.evaluate(() => Array.from(window.__lastB))));
  // A
  await page.evaluate(([fx, v]) => PocMethods.preparePrint(Poc12.buildCase(fx, v)), [fx, v]);
  const t0 = Date.now(); const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true }); const msA = Date.now() - t0;
  if (SAMPLES.has(`${fx}/${v}`)) await writeFile(join(poc, 'evidence', 'pdf', `${fx}_${v}_A.pdf`), pdf);
  const a = await page.evaluate(async ([fx, v, arr]) => Poc12.checkPdf(new Uint8Array(arr), Poc12.buildCase(fx, v)), [fx, v, Array.from(pdf)]);
  out.cases.push({ fixture: fx, variant: v, A: { ...slim(a), bytes: pdf.length, ms: msA }, B: { ...slim(b), bytes: b.bytes, ms: b.ms } });
  console.log(`${fx} ${v.padEnd(13)} A:${a.ok ? 'pass' : 'FAIL'} (${a.pages}p, ${(pdf.length / 1024).toFixed(0)} KB)  B:${b.ok ? 'pass' : 'FAIL'} (${b.pages}p, ${(b.bytes / 1024).toFixed(0)} KB, ${b.ms.total} ms)`);
  for (const [m, r] of [['A', a], ['B', b]]) if (!r.ok) console.log('   ', m, JSON.stringify(Object.fromEntries(Object.entries(r.checks).filter(([, c]) => c.ok === false))), JSON.stringify(r.badBands || []).slice(0, 400));
}

// Sensitivity: broken PDFs must fail the matching check (spec §5 C3 note)
const sens = await page.evaluate(async () => {
  const cases = [
    { name: '符頭を1つ消す', fx: 'P01', v: 'score', expect: 'C3', mutate: (svg, i) => { if (i === 0) svg.querySelector('.vf-notehead path')?.remove(); return svg; } },
    { name: 'コードネームを1つ消す', fx: 'P02', v: 'score', expect: 'C2', mutate: (svg, i) => { if (i === 0) svg.querySelector('text[data-kind=chord]')?.remove(); return svg; } },
    { name: '段を1つ消す', fx: 'P02', v: 'score', expect: 'C2', mutate: (svg, i) => { if (i === 0) svg.querySelector('g[data-system="2"]')?.remove(); return svg; } },
    { name: '次ページに段を重複', fx: 'P03', v: 'analysis-all', expect: 'C2', mutate: (svg, i) => { if (i === 1) { const g = document.querySelector('#__p0')?.cloneNode(true); if (g) { g.removeAttribute('style'); g.removeAttribute('id'); svg.appendChild(g); } } else if (i === 0) { const s = svg.querySelector('g[data-system="3"]').cloneNode(true); s.id = '__p0'; s.style.display = 'none'; document.body.appendChild(s); } return svg; } },
    { name: '楽譜のみに度数が混入', fx: 'P01', v: 'score', expect: 'C4', mutate: (svg, i) => { if (i === 0) { const t = document.createElementNS('http://www.w3.org/2000/svg', 'text'); t.setAttribute('x', 60); t.setAttribute('y', 80); t.setAttribute('font-family', 'NotoSansJP'); t.setAttribute('font-size', 3); t.textContent = '♭9'; svg.appendChild(t); } return svg; } },
    { name: '度数を1つ消す', fx: 'P01', v: 'analysis-all', expect: 'C5', mutate: (svg, i) => { if (i === 0) svg.querySelector('text[data-kind=deg-key]')?.remove(); return svg; } },
    { name: 'メモの1行を消す', fx: 'P03', v: 'analysis-all', expect: 'C6', mutate: (svg, i) => { if (i === 1) svg.querySelector('text[data-kind=memo]')?.remove(); return svg; } },
    { name: '余白にはみ出す', fx: 'P01', v: 'score', expect: 'C7', mutate: (svg, i) => { if (i === 0) { const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect'); r.setAttribute('x', 3); r.setAttribute('y', 120); r.setAttribute('width', 8); r.setAttribute('height', 2); svg.appendChild(r); } return svg; } },
  ];
  const res = [];
  for (const c of cases) {
    const built = Poc12.buildCase(c.fx, c.v);
    const pdf = await PocMethods.makePdfB(built, { mutate: c.mutate });
    const r = await Poc12.checkPdf(pdf.bytes, built);
    document.getElementById('__p0')?.remove();
    res.push({ name: c.name, fixture: c.fx, variant: c.v, expect: c.expect, detected: r.checks[c.expect].ok === false, detail: r.checks[c.expect].detail, failed: Object.entries(r.checks).filter(([, x]) => x.ok === false).map(([k]) => k) });
  }
  return res;
});
out.sensitivity = sens;
for (const s of sens) console.log(`sensitivity ${s.detected ? 'ok ' : 'MISS'} ${s.expect} ${s.name}: ${s.detail}`);

// C8 timing: P03 analysis-all, method B, 5 runs (fonts cached after the first)
out.timing.P03_B = await page.evaluate(async () => { const r = []; for (let i = 0; i < 5; i++) { const x = await Poc12.runB('P03', 'analysis-all'); r.push(x.rec.ms); } return r; });
console.log('C8 P03 B ms:', out.timing.P03_B.map(t => t.total).join(', '));

const pass = m => out.cases.filter(c => c[m].ok).length;
out.summary = { A: `${pass('A')}/${out.cases.length}`, B: `${pass('B')}/${out.cases.length}`, sensitivity: `${sens.filter(s => s.detected).length}/${sens.length}`, pageErrors: errors.length };
console.log('summary', JSON.stringify(out.summary));
await writeFile(join(poc, 'evidence', 'results-chromium.json'), JSON.stringify(out, null, 1));
await browser.close(); server.close();
