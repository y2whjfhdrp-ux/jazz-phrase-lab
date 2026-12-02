// Automated run of POC-04 in Chromium (Playwright). Regenerates the fixtures, serves poc-04,
// opens index.html?auto=<dirs>, and writes evidence/results-auto.json.
// Usage: node poc-04/test/run.mjs [dirs]   e.g. "generated" (default) or "generated,musescore"
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dirs = process.argv[2] || 'generated';
execFileSync(process.execPath, [join(root, 'test', 'make-fixtures.mjs')], { stdio: 'inherit' });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  try { const p = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname.replace(/\/$/, '/index.html'))); res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }); res.end(await readFile(p)); }
  catch { res.writeHead(404); res.end(); }
}).listen(0);
const browser = await chromium.launch();
const page = await browser.newPage();
const errors = []; page.on('pageerror', e => errors.push(e.message));
await page.goto(`http://localhost:${server.address().port}/index.html?auto=${dirs}`);
const result = await page.evaluate(() => window.__auto);
// Sensitivity check: the comparison must notice each kind of loss. Mutate B (or the internal
// score before writing) one way at a time and require at least one R1 mismatch.
result.mutations = await page.evaluate(async () => {
  const X = window.PocMusicXML, C = window.PocCompare;
  const out = [];
  for (const f of ['generated/Y09a.musicxml', 'generated/Y09c.musicxml', 'generated/Y09d.musicxml', 'musescore/X01.musicxml', 'musescore/X03.musicxml', 'musescore/X04.musicxml']) {
    const r = await fetch('fixtures/' + f); if (!r.ok) continue;
    const bytes = new Uint8Array(await r.arrayBuffer());
    const res = X.readFile(f, bytes);
    const eA = C.extract(res.sourceText);
    const xmlB = X.writeXml(res.score);
    const textMut = [
      ['音高', s => s.replace('<step>D</step>', '<step>E</step>')],
      ['変化記号', s => s.replace('<alter>-1</alter>', '<alter>1</alter>')],
      ['オクターブ', s => s.replace('<octave>4</octave>', '<octave>5</octave>')],
      ['長さ', s => s.replace(/<duration>(\d+)<\/duration>/, (m, d) => `<duration>${d * 2}</duration>`)],
      ['付点', s => s.replace('<dot/>', '')],
      ['タイ', s => s.replace('<tie type="start"/>', '')],
      ['連符', s => s.replace('<actual-notes>3</actual-notes>', '<actual-notes>5</actual-notes>')],
      ['奏法', s => s.replace(/<(staccato|accent|tenuto)\/>/, '')],
      ['スラー', s => s.replace(/<slur type="stop"[^>]*\/>/, '')],
      ['前打音の斜線', s => s.replace('<grace slash="yes"/>', '<grace/>')],
      ['臨時記号の表示', s => s.replace(/<accidental>[a-z-]+<\/accidental>/, '')],
      ['コードの種類', s => s.replace(/<kind([^>]*)>dominant<\/kind>/, '<kind$1>major</kind>')],
      ['コードの記号表示', s => s.replace(' use-symbols="yes"', '')],
      ['コードの表示文字', s => s.replace(/<kind text="[^"]*"/, '<kind text="X"')],
      ['コードの位置', s => s.replace(/<offset>(\d+)<\/offset>/, (m, d) => `<offset>${d * 2}</offset>`)],
      ['テンション', s => s.replace('<degree-alter>-1</degree-alter>', '<degree-alter>0</degree-alter>')],
      ['分数コード', s => s.replace(/<bass>[\s\S]*?<\/bass>/, '')],
      ['拍子', s => s.replace('<beats>4</beats>', '<beats>3</beats>')],
      ['調号', s => s.replace(/<fifths>(-?\d+)<\/fifths>/, (m, d) => `<fifths>${+d + 1}</fifths>`)],
      ['弱起', s => s.replace(' implicit="yes"', '')],
    ];
    for (const [label, fn] of textMut) {
      const mutated = fn(xmlB);
      if (mutated === xmlB) continue; // not applicable to this piece
      out.push({ file: f, label, detected: C.diff(eA, C.extract(mutated)).mismatches.length > 0 });
    }
    // a converter that silently drops a chord or a grace note must be caught too
    const s2 = structuredClone(res.score);
    if (s2.chords.length) { s2.chords.splice(1, 1); out.push({ file: f, label: '変換でコードを1つ落とす', detected: C.diff(eA, C.extract(X.writeXml(s2))).mismatches.length > 0 }); }
    const s3 = structuredClone(res.score); const gEv = s3.events.find(e => e.graces);
    if (gEv) { gEv.graces.pop(); out.push({ file: f, label: '変換で前打音を1つ落とす', detected: C.diff(eA, C.extract(X.writeXml(s3))).mismatches.length > 0 }); }
  }
  return out;
});
result.pageErrors = errors;
await mkdir(join(root, 'evidence'), { recursive: true });
await writeFile(join(root, 'evidence', 'results-auto.json'), JSON.stringify(result, null, 1));
await browser.close(); server.close();

let bad = 0;
for (const run of result.runs) {
  if (run.error) { console.log(`${run.dir}: ERROR ${run.error}`); bad++; continue; }
  console.log(`\n== ${run.dir} ==`);
  for (const c of run.cases) {
    const what = c.status === 'ok' ? `ok R1 ${c.R1.compared - c.R1.mismatches.length}/${c.R1.compared} drops=${c.silentDrops.length} reread=${c.reread} warn=${c.warnings.length} read=${c.readMs}ms` : `${c.status} ${c.code || ''} ${c.message}`;
    console.log(`${c.verdict ? 'PASS' : 'FAIL'} ${c.file.padEnd(16)} expect=${c.expect.padEnd(3)} ${what}`);
    if (!c.verdict) { bad++; if (c.R1) for (const m of c.R1.mismatches.slice(0, 8)) console.log('    ', m.key, '| A:', m.a, '| B:', m.b); for (const s of c.silentDrops || []) console.log('     silent', s); }
  }
  for (const p of run.pairs) { console.log(`R4 ${p.base}: ${p.same ? 'same' : 'DIFFERENT'}`); if (!p.same) bad++; }
  for (const r of run.R2) { console.log(`R2 ${r.a} vs ${r.c}: ${r.pass ? 'PASS' : 'FAIL'} ${r.error || ''}${r.explained?.length ? ` (MuseScore側の差 ${r.explained.length}件を記録)` : ''}`); if (!r.pass) { bad++; for (const m of r.mismatches) console.log('    ', m.key, '| A:', m.a, '| C:', m.b); } }
}
const missed = result.mutations.filter(m => !m.detected);
console.log(`\nmutation check: ${result.mutations.length - missed.length}/${result.mutations.length} detected`);
for (const m of missed) { console.log('  MISSED', m.file, m.label); bad++; }
if (errors.length) { console.log('page errors:', errors); bad++; }
console.log(bad ? `\n${bad} problem(s)` : '\nall passed');
process.exit(bad ? 1 : 0);
