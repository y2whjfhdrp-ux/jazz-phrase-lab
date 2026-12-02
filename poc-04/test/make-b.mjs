// Writes B (the app's re-export) for each MuseScore file, for the R3 visual check and the R2 re-export.
// Usage: node poc-04/test/make-b.mjs <outDir>
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2] || join(root, 'fixtures', 'roundtrip');
mkdirSync(out, { recursive: true });
const b = await chromium.launch(); const p = await b.newPage();
await p.setContent('<html></html>');
for (const s of ['vendor/fflate.js', 'musicxml.js']) await p.addScriptTag({ path: join(root, s) });
for (const x of ['X01', 'X02', 'X03', 'X04', 'X05']) {
  const bytes = [...readFileSync(join(root, 'fixtures', 'musescore', x + '.musicxml'))];
  const xml = await p.evaluate(a => PocMusicXML.writeXml(PocMusicXML.readFile('a.musicxml', new Uint8Array(a)).score), bytes);
  writeFileSync(join(out, x + '_B.musicxml'), xml);
  console.log(x + '_B.musicxml', xml.length, 'chars');
}
await b.close();
