// POC-05 checks that need MusicXML (DOMParser/XMLSerializer), run in Chromium with Playwright (spec §8 step 2).
// Serves the repository root so that the page can load ../poc-04. Writes evidence/results-browser.json and the
// files for the MuseScore check (M1) to evidence/musescore-check/.
// Usage: cd poc-05 && node test/run-browser.mjs
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const { Note } = require('tonal');
const here = dirname(fileURLToPath(import.meta.url));
const poc = join(here, '..'), repo = join(poc, '..');
execFileSync(process.execPath, [join(here, 'make-fixtures.mjs')], { stdio: 'inherit' });
const zManifest = JSON.parse(readFileSync(join(poc, 'fixtures', 'generated', 'manifest.json'), 'utf8'));
const tPath = join(poc, 'fixtures', 'musescore', 'manifest.json');
const tManifest = existsSync(tPath) ? JSON.parse(readFileSync(tPath, 'utf8')) : [];

const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  try { const p = join(repo, decodeURIComponent(new URL(req.url, 'http://x').pathname)); res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }); res.end(await readFile(p)); }
  catch { res.writeHead(404); res.end(); }
}).listen(0);
const browser = await chromium.launch();
const page = await browser.newPage();
const errors = []; page.on('pageerror', e => errors.push(e.message));
await page.goto(`http://localhost:${server.address().port}/poc-05/index.html`);

const result = await page.evaluate(async ({ zManifest, tManifest }) => {
  const X = window.PocMusicXML, T = window.PocTranspose, CC = window.PocConcert, Cmp = window.PocCompare;
  const get = async p => { const r = await fetch(p); if (!r.ok) throw new Error('missing ' + p); return new Uint8Array(await r.arrayBuffer()); };
  const MS = '../poc-04/fixtures/musescore/';
  const ENH = { major: ['C#', 'Db', 'F#', 'Gb', 'B', 'Cb'], minor: ['G#', 'Ab', 'D#', 'Eb', 'A#', 'Bb'] };
  const keysFor = s => { const m = s.baseKey.mode === 'minor' ? 'minor' : 'major'; return [...new Set([...T.DEFAULT_KEYS[m], ...ENH[m]])]; };
  const nm = p => p ? T.name(p) : null;
  // flat list of the facts transposition must get right
  const facts = s => {
    const f = [];
    s.measures.forEach((m, i) => { if (m.key) f.push([`M${i + 1}.key`, `${m.key.fifths} ${m.key.mode ?? ''}`]); });
    s.events.forEach((e, i) => {
      (e.graces || []).forEach((g, j) => { f.push([`E${i}.g${j}.pitch`, nm(g.pitch)]); f.push([`E${i}.g${j}.acc`, JSON.stringify(g.acc ?? null)]); });
      f.push([`E${i}.pitch`, e.rest ? 'rest' : nm(e.pitch)]); f.push([`E${i}.acc`, JSON.stringify(e.acc ?? null)]);
    });
    s.chords.forEach((c, i) => { f.push([`C${i}.root`, nm(c.root)]); f.push([`C${i}.bass`, c.bass ? nm({ step: c.bass.step, alter: c.bass.alter }) : '-']); f.push([`C${i}.at`, c.at]); });
    return f;
  };
  const diff = (a, b) => { const out = []; const mb = new Map(facts(b)); const fa = facts(a); for (const [k, v] of fa) if (mb.get(k) !== v) out.push({ key: k, a: v, b: mb.get(k) ?? null }); if (fa.length !== mb.size) out.push({ key: 'count', a: fa.length, b: mb.size }); return { n: fa.length, out }; };
  const out = { identity: [], roundtrip: [], timing: [], concert: [], rejects: [], musescoreCheck: {}, x06d: null };

  // B1: the accidental rule reproduces MuseScore's own accidentals (no transposition)
  const scores = {};
  for (const id of ['X01', 'X02', 'X03', 'X04', 'X05']) {
    const r = X.readFile(id + '.musicxml', await get(MS + id + '.musicxml'));
    scores[id] = T.withKeys(r.score);
    const re = T.respellAccidentals(structuredClone(r.score), r.score);
    const d = diff(r.score, re);
    out.identity.push({ file: id, checks: d.n, mismatches: d.out });
  }
  // B2: 12 keys + enharmonic keys, write MusicXML, read back, same facts; and POC-04 compare on the files
  for (const [id, s] of Object.entries(scores)) {
    for (const k of keysFor(s)) {
      const t0 = performance.now();
      const t = T.transpose(s, { key: k });
      out.timing.push(performance.now() - t0);
      const xml = X.writeXml(t.score);
      const back = X.readXml(xml).score;
      const d = diff(t.score, back);
      const c = Cmp.diff(Cmp.extract(xml), Cmp.extract(X.writeXml(back)));
      out.roundtrip.push({ file: id, key: k, checks: d.n + c.compared, mismatches: [...d.out, ...c.mismatches], sections: t.report.sections, simplified: t.report.simplified.length });
    }
  }
  // B3: transposing-instrument parts made from X01 must come back to X01
  const x01 = X.readFile('X01.musicxml', await get(MS + 'X01.musicxml'));
  const x01s = T.withKeys(x01.score);
  const concertCase = async (path, m) => {
    try {
      const r = CC.readConcert(m.file, await get(path));
      if (m.expect === 'reject') return { file: m.file, ok: false, got: 'loaded', want: m.code };
      const ref = m.compareWith === 'X01' ? x01s : scores[m.compareWith];
      const d = diff(ref, r.score);
      if (r.score.baseKey.step !== ref.baseKey.step || r.score.baseKey.alter !== ref.baseKey.alter) d.out.push({ key: 'baseKey', a: nm(ref.baseKey), b: nm(r.score.baseKey) });
      return { file: m.file, note: m.note, ok: d.out.length === 0 && !!r.concert, message: r.concert?.message, checks: d.n, mismatches: d.out };
    } catch (e) {
      return { file: m.file, note: m.note, ok: m.expect === 'reject' && e.code === m.code, code: e.code, message: e.message };
    }
  };
  for (const m of zManifest) (m.expect === 'reject' ? out.rejects : out.concert).push(await concertCase('fixtures/generated/' + m.file, m));
  for (const m of tManifest) out.concert.push(await concertCase('fixtures/musescore/' + m.file, m));
  // X06d (POC-04's MuseScore B♭ trumpet part): concert pitches, checked against Tonal outside the page
  {
    const bytes = await get(MS + 'X06d.musicxml');
    const r = CC.readConcert('X06d.musicxml', bytes);
    const writtenText = new TextDecoder().decode(bytes);
    out.x06d = { message: r.concert.message, concert: r.score.events.filter(e => e.pitch).map(e => nm(e.pitch)), keys: r.score.measures.filter(m => m.key).map(m => m.key.fifths), writtenText };
    out.musescoreCheck['X06d_concert.musicxml'] = X.writeXml(r.score);
  }
  // M1 files for the MuseScore check
  for (const [id, keys] of [['X01', ['Db', 'F#', 'B']], ['X04', ['Gb', 'C#']], ['X02', ['Db']], ['X03', ['C#']]])
    for (const k of keys) out.musescoreCheck[`${id}_to_${k.replace('#', 's')}.musicxml`] = X.writeXml(T.transpose(scores[id], { key: k }).score);
  return out;
}, { zManifest, tManifest });

// X06d expected: every written note a major second lower (Tonal)
const written = [...result.x06d.writtenText.matchAll(/<pitch>\s*<step>([A-G])<\/step>\s*(?:<alter>(-?\d+)<\/alter>\s*)?<octave>(-?\d+)<\/octave>/g)]
  .map(([, s, a, o]) => s + (+a > 0 ? '#'.repeat(+a) : 'b'.repeat(-(+a || 0))) + o);
const want = written.map(n => Note.transpose(n, '-2M'));
result.x06dCheck = { written, concert: result.x06d.concert, want, keys: result.x06d.keys, message: result.x06d.message,
  ok: JSON.stringify(want) === JSON.stringify(result.x06d.concert) && result.x06d.keys[0] === 0 };
delete result.x06d;

const files = result.musescoreCheck; delete result.musescoreCheck;
await mkdir(join(poc, 'evidence', 'musescore-check'), { recursive: true });
for (const [f, xml] of Object.entries(files)) await writeFile(join(poc, 'evidence', 'musescore-check', f), xml);
const t = result.timing.sort((a, b) => a - b);
result.timing = { count: t.length, medianMs: +t[Math.floor(t.length / 2)].toFixed(2), maxMs: +t[t.length - 1].toFixed(2) };
result.pageErrors = errors;
result.date = new Date().toISOString();
result.browser = browser.version();
await writeFile(join(poc, 'evidence', 'results-browser.json'), JSON.stringify(result, null, 1));
await browser.close(); server.close();

const sum = (arr) => ({ cases: arr.length, checks: arr.reduce((s, r) => s + (r.checks || 0), 0), bad: arr.filter(r => r.mismatches ? r.mismatches.length : !r.ok).length });
console.log('B1 accidentals identity', JSON.stringify(sum(result.identity)));
for (const r of result.identity) if (r.mismatches.length) console.log('  ', r.file, JSON.stringify(r.mismatches.slice(0, 6)));
console.log('B2 roundtrip', JSON.stringify(sum(result.roundtrip)));
for (const r of result.roundtrip) if (r.mismatches.length) console.log('  ', r.file, r.key, JSON.stringify(r.mismatches.slice(0, 4)));
console.log('B3 concert', JSON.stringify(sum(result.concert)));
for (const r of result.concert) console.log('  ', r.file, r.ok ? 'OK' : 'NG', r.message || '', r.mismatches?.length ? JSON.stringify(r.mismatches.slice(0, 4)) : '');
console.log('B4 rejects', JSON.stringify(sum(result.rejects)));
for (const r of result.rejects) console.log('  ', r.file, r.ok ? 'OK' : 'NG', r.code, r.message);
console.log('X06d', result.x06dCheck.ok ? 'OK' : 'NG', result.x06dCheck.message);
console.log('timing', JSON.stringify(result.timing), 'pageErrors', errors.length);
