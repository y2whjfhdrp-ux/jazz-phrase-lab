// Makes the transposing-instrument parts Z01–Z09 (spec §5.2) from POC-04's MuseScore file X01 (concert pitch).
// The written pitches are made with Tonal only, so the expected concert result is X01 itself and the converter
// in concert.js / transpose.js is checked against an independent source.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { Note, Key } = require('tonal');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = readFileSync(join(root, '..', 'poc-04', 'fixtures', 'musescore', 'X01.musicxml'), 'utf8');
const out = join(root, 'fixtures', 'generated');
mkdirSync(out, { recursive: true });

const acc = a => (a > 0 ? '#'.repeat(a) : 'b'.repeat(-a));
// Written = concert + up; the MusicXML <transpose> says written -> sounding, i.e. the opposite way.
function written(text, up, transpose) {
  let s = text
    .replace(/<pitch>\s*<step>([A-G])<\/step>\s*(?:<alter>(-?\d+)<\/alter>\s*)?<octave>(-?\d+)<\/octave>\s*<\/pitch>/g, (m, st, al, oc) => {
      const n = Note.get(Note.transpose(st + acc(+(al || 0)) + oc, up));
      return `<pitch><step>${n.letter}</step>${n.alt ? `<alter>${n.alt}</alter>` : ''}<octave>${n.oct}</octave></pitch>`;
    })
    .replace(/<(root|bass)>\s*<\1-step>([A-G])<\/\1-step>\s*(?:<\1-alter>(-?\d+)<\/\1-alter>\s*)?/g, (m, kind, st, al) => {
      const n = Note.get(Note.transpose(st + acc(+(al || 0)), up));
      return `<${kind}><${kind}-step>${n.letter}</${kind}-step>${n.alt ? `<${kind}-alter>${n.alt}</${kind}-alter>` : ''}`;
    })
    .replace(/<fifths>(-?\d+)<\/fifths>/g, (m, f) => `<fifths>${Key.majorKey(Note.transpose(Note.transposeFifths('C', +f), up)).alteration}</fifths>`)
    .replace(/<accidental[^>]*>[^<]*<\/accidental>/g, ''); // shown accidentals are rebuilt by the reader
  if (transpose) s = s.replace(/(<\/clef>)/, `$1\n        ${transpose}`);
  return s;
}
const tp = (d, c, o) => `<transpose><diatonic>${d}</diatonic><chromatic>${c}</chromatic>${o ? `<octave-change>${o}</octave-change>` : ''}</transpose>`;

const files = [
  ['Z01_trumpet_Bb.musicxml', '2M', tp(-1, -2), 'ok', 'B♭トランペット'],
  ['Z02_alto_Eb.musicxml', '6M', tp(-5, -9), 'ok', 'E♭アルトサックス'],
  ['Z03_tenor_Bb.musicxml', '9M', tp(-1, -2, -1), 'ok', 'B♭テナーサックス'],
  ['Z04_bari_Eb.musicxml', '13M', tp(-5, -9, -1), 'ok', 'E♭バリトンサックス'],
  ['Z05_horn_F.musicxml', '5P', tp(-4, -7), 'ok', 'F管ホルン'],
];
const manifest = files.map(([f, up, t, expect, note]) => { writeFileSync(join(out, f), written(src, up, t)); return { file: f, expect, note, up, compareWith: 'X01' }; });

// refusals
const base = written(src, '2M', tp(-1, -2));
const m3 = base.indexOf('<measure number="3"');
const z06 = base.slice(0, m3) + base.slice(m3).replace(/(<measure number="3"[^>]*>)/, `$1\n      <attributes>${tp(-5, -9)}</attributes>`);
const z07 = base.replace(/(<transpose>[\s\S]*?<\/transpose>)/, `$1${tp(-1, -2)}`);
const z08 = base.replace('</transpose>', '<double/></transpose>');
const z09 = written(src, '2M', tp(-1, -7));
for (const [f, text, note] of [['Z06_change.musicxml', z06, '第3小節で持ち替え'], ['Z07_two.musicxml', z07, 'transposeが2つ'], ['Z08_double.musicxml', z08, 'doubleあり'], ['Z09_invalid.musicxml', z09, 'diatonic −1・chromatic −7']]) {
  writeFileSync(join(out, f), text); manifest.push({ file: f, expect: 'reject', code: 'J07', note });
}
writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 1));
console.log(`fixtures: ${manifest.length} files in ${out}`);
