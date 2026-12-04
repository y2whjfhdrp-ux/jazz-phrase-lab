// POC-04のMuseScore譜例（X01〜X05）を、S1で決めた楽譜データ（Score）のJSONに変換する。
// 一度だけ手で動かして、結果を test/fixtures/scores/ に入れておく（テストのたびには動かさない）。
//   cd app && node test/tools/poc04-to-score.mjs
// 読み込みはPOC-04の musicxml.js をそのまま使う（jsdomでブラウザーのまねをする）。
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '../../..');
const out = join(here, '../fixtures/scores');
const dom = new JSDOM('');
globalThis.DOMParser = dom.window.DOMParser;
globalThis.document = dom.window.document;
const require = createRequire(import.meta.url);
const mx = require(join(repo, 'poc-04/musicxml.js'));

const CLEFS = { 'G/2': 'treble', 'F/4': 'bass' };

function convert(poc) {
  const s = poc.score;
  let time = null;
  const keys = [];
  let clef = null;
  const measures = s.measures.map((m, i) => {
    if (m.time) time = `${m.time.beats}/${m.time.beatType}`;
    if (m.key) keys.push({ measure: i, fifths: m.key.fifths });
    if (m.clef) {
      const c = CLEFS[`${m.clef.sign}/${m.clef.line}`];
      if (!c || m.clef.octave) throw new Error(`音部記号 ${m.clef.sign}${m.clef.line} は対象外`);
      if (clef && clef !== c) throw new Error('途中の音部記号の変更は対象外');
      clef = c;
    }
    const out = { at: m.at, len: m.len, time };
    if (m.pickup) out.pickup = true;
    if (m.barRight && m.barRight !== 'regular') out.barRight = m.barRight;
    return out;
  });
  const note = (ev) => {
    const o = { id: ev.id };
    if (ev.at !== undefined) { o.at = ev.at; o.len = ev.len; }
    if (ev.rest) o.rest = true; else o.pitch = ev.pitch;
    if (ev.measureRest) o.measureRest = true;
    for (const k of ['type', 'dots', 'tie', 'tuplet', 'artic', 'slash']) if (ev[k] !== undefined) o[k] = ev[k];
    if (ev.acc) o.acc = ev.acc;
    if (ev.graces) o.graces = ev.graces.map(note);
    return o;
  };
  const chords = s.chords.map((c, i) => ({ id: 'c' + (i + 1), ...c }));
  return {
    version: 1,
    clef: clef ?? 'treble',
    referenceKey: null,
    measures,
    keys: keys.length ? keys : [{ measure: 0, fifths: 0 }],
    analysisKeys: [],
    events: s.events.map(note),
    chords,
    slurs: s.slurs,
  };
}

for (const name of ['X01', 'X02', 'X03', 'X04', 'X05']) {
  const text = readFileSync(join(repo, `poc-04/fixtures/musescore/${name}.musicxml`), 'utf8');
  const res = mx.readXml(text);
  const score = convert(res);
  writeFileSync(join(out, `${name}.json`), JSON.stringify(score, null, 1) + '\n');
  console.log(name, score.measures.length, '小節', score.events.length, '音', score.chords.length, 'コード');
}
