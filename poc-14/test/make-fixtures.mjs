// POC-14 test data (spec §4). Writes app/fixtures/: TD-23 to TD-26 and TD-30 as MusicXML (+ .mxl), copies of
// the MuseScore files X01-X05 / T01 (POC-04, POC-05) and the broken files of TD-29 (POC-04's refusals),
// and manifest.json. The MusicXML imitates MuseScore 4 output, like POC-04's generated files.
// Usage: node poc-14/test/make-fixtures.mjs
import { createRequire } from 'node:module';
import { mkdir, writeFile, rm, copyFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const repo = join(root, '..');
const fflate = require(join(repo, 'poc-04', 'vendor', 'fflate.js'));
const out = join(root, 'app', 'fixtures');
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const enc = new TextEncoder();
const manifest = [];

// ---------- tiny MusicXML builder (divisions = 480 per quarter) ----------
const DIV = 480;
const DUR = { w: 4, h: 2, q: 1, 8: 0.5, 16: 0.25, 32: 0.125 };
const TYPE = { w: 'whole', h: 'half', q: 'quarter', 8: 'eighth', 16: '16th', 32: '32nd' };
const ALT = { '#': 1, '##': 2, b: -1, bb: -2, '': 0 };
const ACC = { 1: 'sharp', 2: 'double-sharp', '-1': 'flat', '-2': 'flat-flat', 0: 'natural' };
const KEY_ALT = f => { const o = {}; for (let i = 0; i < Math.abs(f); i++) o['FCGDAEB'[f > 0 ? i : 6 - i]] = f > 0 ? 1 : -1; return o; };

// Bar text: tokens separated by spaces.
//   C4:q  R:8  E4:q.  (dotted)  G4:h~ (tie into the next token)  {C5:8 D5:8 E5:8} (triplet)  {A4:q B4:q C5:q} (quarter triplet)
//   (C#5 D5)E5:q  grace notes before a note;  (/C#5)D5:q  one slashed grace;  > accent  ^ staccato  _ tenuto (suffix)
//   [ and ] after a token start / stop a slur
function parseBar(text) {
  const toks = [];
  let tup = null;
  for (let raw of text.trim().split(/\s+/)) {
    let tupStart = false, tupStop = false;
    if (raw.startsWith('{')) { tupStart = true; raw = raw.slice(1); tup = { n: 0 }; }
    if (raw.endsWith('}')) { tupStop = true; raw = raw.slice(0, -1); }
    const t = { graces: [], artic: [], slur: [] };
    const g = /^\((\/?)([^)]*)\)/.exec(raw);
    if (g) { t.graces = g[2].split(',').map(s => s.trim()).filter(Boolean); t.slash = !!g[1]; raw = raw.slice(g[0].length); }
    while (/[>^_\[\]]$/.test(raw)) {
      const c = raw.at(-1); raw = raw.slice(0, -1);
      if (c === '>') t.artic.push('accent'); if (c === '^') t.artic.push('staccato'); if (c === '_') t.artic.push('tenuto');
      if (c === '[') t.slur.push('start'); if (c === ']') t.slur.push('stop');
    }
    if (raw.endsWith('~')) { t.tie = true; raw = raw.slice(0, -1); }
    const m = /^([A-GR])(##|#|bb|b)?(\d)?:(w|h|q|8|16|32)(\.?)$/.exec(raw);
    if (!m) throw new Error('bad token ' + raw);
    t.rest = m[1] === 'R';
    if (!t.rest) t.pitch = { step: m[1], alter: ALT[m[2] || ''], octave: Number(m[3]) };
    t.dur = m[4]; t.dots = m[5] ? 1 : 0;
    if (tup) { t.tup = tupStart ? 'start' : tupStop ? 'stop' : 'mid'; }
    toks.push(t);
    if (tupStop) tup = null;
  }
  return toks;
}
const ticks = t => DUR[t.dur] * (t.dots ? 1.5 : 1) * (t.tup ? 2 / 3 : 1);

function pitchXml(p) {
  return `        <pitch>\n          <step>${p.step}</step>\n${p.alter ? `          <alter>${p.alter}</alter>\n` : ''}          <octave>${p.octave}</octave>\n          </pitch>\n`;
}
function harmonyXml(h, offsetDiv) {
  const m = /^([A-G])(#|b)?$/.exec(h.root);
  let x = `      <harmony print-frame="no">\n        <root>\n          <root-step>${m[1]}</root-step>\n${m[2] ? `          <root-alter>${ALT[m[2]]}</root-alter>\n` : ''}          </root>\n`;
  x += `        <kind text="${h.text}">${h.kind}</kind>\n`;
  for (const [v, a, ty] of h.degrees || []) x += `        <degree>\n          <degree-value>${v}</degree-value>\n          <degree-alter>${a}</degree-alter>\n          <degree-type>${ty}</degree-type>\n          </degree>\n`;
  if (offsetDiv) x += `        <offset>${offsetDiv}</offset>\n`;
  return x + '        </harmony>\n';
}

// spec: {title, part, bars:[{t, time?, key?, chords?:[[quarterOffset, root, kind, text, degrees?]]}], pickup (bool), clef}
function build(spec) {
  let body = '', tieOpen = null, slurNo = 0, keyF = 0;
  const openSlurs = [];
  spec.bars.forEach((bar, i) => {
    const toks = parseBar(bar.t);
    const num = spec.pickup ? i : i + 1;
    let x = `    <measure number="${num}"${spec.pickup && i === 0 ? ' implicit="yes"' : ''} width="200">\n`;
    if (i === 0 || bar.time || bar.key !== undefined) {
      x += '      <attributes>\n';
      if (i === 0) x += `        <divisions>${DIV}</divisions>\n`;
      if (bar.key !== undefined) { keyF = bar.key; x += `        <key>\n          <fifths>${bar.key}</fifths>\n          </key>\n`; }
      if (bar.time) x += `        <time>\n          <beats>${bar.time[0]}</beats>\n          <beat-type>${bar.time[1]}</beat-type>\n          </time>\n`;
      if (i === 0) x += spec.clef === 'F' ? '        <clef>\n          <sign>F</sign>\n          <line>4</line>\n          </clef>\n' : '        <clef>\n          <sign>G</sign>\n          <line>2</line>\n          </clef>\n';
      x += '      </attributes>\n';
    }
    const state = new Map(); const keyAlt = KEY_ALT(keyF);
    const accFor = (p, inheritTie) => {
      const k = p.step + p.octave, cur = state.has(k) ? state.get(k) : (keyAlt[p.step] || 0);
      state.set(k, p.alter);
      if (inheritTie) return null;
      return cur === p.alter ? null : ACC[p.alter];
    };
    const chords = (bar.chords || []).map(c => ({ at: c[0], root: c[1], kind: c[2], text: c[3], degrees: c[4] })).sort((a, b) => a.at - b.at);
    let pos = 0, ci = 0;
    for (const t of toks) {
      const len = ticks(t);
      while (ci < chords.length && chords[ci].at < pos + len - 1e-9) { x += harmonyXml(chords[ci], Math.round((chords[ci].at - pos) * DIV)); ci++; }
      for (const gp of t.graces) {
        const m = /^([A-G])(##|#|bb|b)?(\d)$/.exec(gp); const p = { step: m[1], alter: ALT[m[2] || ''], octave: Number(m[3]) };
        const a = accFor(p, false);
        x += `      <note>\n        <grace${t.slash ? ' slash="yes"' : ''}/>\n${pitchXml(p)}        <voice>1</voice>\n        <type>eighth</type>\n${a ? `        <accidental>${a}</accidental>\n` : ''}        <stem>up</stem>\n        </note>\n`;
      }
      const tieStop = !!tieOpen && !t.rest;
      if (tieOpen && (t.rest || tieOpen.step + tieOpen.alter + tieOpen.octave !== t.pitch.step + t.pitch.alter + t.pitch.octave)) throw new Error('tie to another pitch in ' + spec.title);
      let n = '      <note>\n';
      n += t.rest ? '        <rest/>\n' : pitchXml(t.pitch);
      n += `        <duration>${Math.round(len * DIV)}</duration>\n`;
      if (tieStop) n += '        <tie type="stop"/>\n';
      if (t.tie) n += '        <tie type="start"/>\n';
      n += `        <voice>1</voice>\n        <type>${TYPE[t.dur]}</type>\n`;
      if (t.dots) n += '        <dot/>\n';
      if (!t.rest) { const a = accFor(t.pitch, tieStop && pos === 0); if (a) n += `        <accidental>${a}</accidental>\n`; }
      if (t.tup) n += '        <time-modification>\n          <actual-notes>3</actual-notes>\n          <normal-notes>2</normal-notes>\n          </time-modification>\n';
      if (!t.rest) n += '        <stem>up</stem>\n';
      const nots = [];
      if (tieStop) nots.push('<tied type="stop"/>');
      if (t.tie) nots.push('<tied type="start"/>');
      if (t.tup === 'start') nots.push('<tuplet type="start" bracket="yes"/>');
      if (t.tup === 'stop') nots.push('<tuplet type="stop"/>');
      for (const s of t.slur) {
        if (s === 'start') { slurNo++; openSlurs.push(slurNo); nots.push(`<slur type="start" number="${slurNo}"/>`); }
        else { const k = openSlurs.pop(); nots.push(`<slur type="stop" number="${k}"/>`); }
      }
      if (t.artic.length) nots.push(`<articulations>${t.artic.map(a => `<${a}/>`).join('')}</articulations>`);
      if (nots.length) n += `        <notations>\n          ${nots.join('\n          ')}\n          </notations>\n`;
      x += n + '        </note>\n';
      tieOpen = t.tie ? t.pitch : null;
      pos += len;
    }
    while (ci < chords.length) { x += harmonyXml(chords[ci], Math.round((chords[ci].at - pos) * DIV)); ci++; }
    if (i === spec.bars.length - 1) x += '      <barline location="right">\n        <bar-style>light-heavy</bar-style>\n        </barline>\n';
    body += x + '    </measure>\n';
  });
  return `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
  <work>
    <work-title>${spec.title}</work-title>
    </work>
  <identification>
    <encoding>
      <software>POC-14 make-fixtures</software>
      </encoding>
    </identification>
  <part-list>
    <score-part id="P1">
      <part-name>${spec.part || 'Trombone'}</part-name>
      </score-part>
    </part-list>
  <part id="P1">
${body}  </part>
</score-partwise>
`;
}
function mxl(name, xml) {
  const container = `<?xml version="1.0" encoding="UTF-8"?>\n<container>\n  <rootfiles>\n    <rootfile full-path="${name}.musicxml" media-type="application/vnd.recordare.musicxml+xml"/>\n  </rootfiles>\n</container>\n`;
  return fflate.zipSync({ 'META-INF/container.xml': enc.encode(container), [`${name}.musicxml`]: enc.encode(xml) });
}
async function emit(id, spec, extra) {
  const xml = build(spec);
  await writeFile(join(out, id + '.musicxml'), xml);
  await writeFile(join(out, id + '.mxl'), mxl(id, xml));
  manifest.push({ id, file: id + '.mxl', kind: 'td', note: spec.note, ...extra });
}

const ii = (r, k = 'minor-seventh', t = 'm7') => [r, k, t];
// TD-23: 4/4 -> 3/4 -> 7/8, ties over barlines and over the meter change, a triplet
await emit('TD23', {
  title: 'TD-23 拍子の途中変更', note: '4/4→3/4→7/8、小節線・拍子変更をまたぐタイ、3連符',
  bars: [
    { t: 'C4:q E4:8 G4:8 B4:q A4:q~', time: [4, 4], key: 0, chords: [[0, 'C', 'major-seventh', 'Maj7'], [2, 'A', 'minor-seventh', 'm7']] },
    { t: 'A4:8 G4:8 {F4:8 E4:8 D4:8} E4:h', chords: [[0, ...ii('D')], [2, 'G', 'dominant', '7']] },
    { t: 'C5:q. B4:8 A4:q~', time: [3, 4], chords: [[0, 'E', 'minor-seventh', 'm7']] },
    { t: 'A4:q G4:8 F#4:8 E4:q', chords: [[0, 'A', 'dominant', '7'], [1.5, 'D', 'dominant', '7']] },
    { t: 'D4:8 E4:8 F#4:8 G4:8 A4:8 B4:8 C5:8~', time: [7, 8], chords: [[0, ...ii('D')], [1, 'G', 'dominant', '7']] },
    { t: 'C5:q B4:8 A4:8 G4:q.', chords: [[0, 'C', 'major-seventh', 'Maj7']] },
  ],
}, {
  edits: [
    { label: 'AT-03 4拍目から2分音符（小節線でタイに分かれる）', cmd: { op: 'overwrite', at: 2880, len: 1920, pitch: { step: 'D', alter: 0, octave: 5 } },
      expect: { events: [[2880, 960, 'D5', 'start'], [3840, 960, 'D5', 'stop']] } },
    { label: '3/4の小節に8分を挿入（後ろが7/8へずれる）', cmd: { op: 'insert', at: 7680, len: 480, pitch: { step: 'E', alter: 0, octave: 5 } } },
    { label: '7/8の音を削除（休符に）', cmd: { op: 'remove', pick: { bar: 4, index: 2 } } },
  ],
});

// TD-24: pickup + 16 bars (the upper limit)
const td24 = ['C5:8'];
const lines = [
  'F5:8 E5:8 D5:8 C5:8 Bb4:q A4:q', 'G4:8 A4:8 Bb4:8 C5:8 D5:8 E5:8 F5:q~', 'F5:q E5:8 D5:8 C#5:8 D5:8 E5:8 G5:8', 'F5:h. R:8 C5:8',
  'Bb4:8 A4:8 G4:8 F4:8 E4:8 G4:8 Bb4:8 D5:8~', 'D5:q C5:8 Bb4:8 A4:q G4:q', '{F4:8 G4:8 A4:8} Bb4:8 C5:8 D5:q Eb5:q', 'D5:h R:h',
  'F4:8 A4:8 C5:8 E5:8 D5:q. C5:8', 'Bb4:8 D5:8 F5:8 A5:8 G5:q F5:q', 'E5:8 G5:8 Bb5:8 D6:8 C6:h~', 'C6:q Bb5:8 A5:8 G5:q E5:q',
  'F5:8 E5:8 Eb5:8 D5:8 Db5:8 C5:8 B4:8 Bb4:8', 'A4:q (C5,B4)Bb4:q A4:q G4:q', 'F4:8 A4:8 C5:8 E5:8 G5:8 F5:8 D5:8 E5:8', 'F5:w',
];
await emit('TD24', {
  title: 'TD-24 弱起＋通常16小節', note: '弱起（8分）＋通常16小節。上限ちょうど', pickup: true,
  bars: [{ t: td24[0], time: [4, 4], key: -1 }, ...lines.map((t, i) => ({ t, chords: [[0, ['F', 'G', 'C', 'F', 'Bb', 'Bb', 'E', 'A', 'D', 'G', 'C', 'F', 'Bb', 'Bb', 'C', 'F'][i], i % 4 === 3 ? 'dominant' : 'major-seventh', i % 4 === 3 ? '7' : 'Maj7'], [2, 'D', 'dominant', '7', i === 8 ? [[9, -1, 'add']] : undefined]] }))],
}, {
  edits: [
    { label: 'タイでつながった音の音高を変える（両方の片が変わる）', cmd: { op: 'setPitch', pick: { bar: 2, index: 6 }, pitch: { step: 'E', alter: 0, octave: 5 } } },
    { label: '最後の小節へ挿入すると17小節目が必要 → 拒否（AT-30）', cmd: { op: 'insert', at: 'barStart:16', len: 960, pitch: { step: 'G', alter: 0, octave: 4 } }, expectError: 'limit' },
    { label: '小節を足す → 拒否（AT-02）', cmd: { op: 'addBar' }, expectError: 'limit' },
  ],
});

// TD-25: single and multiple grace notes, a slur, articulations
await emit('TD25', {
  title: 'TD-25 前打音', note: '単音・複数音の前打音、スラー、奏法', clef: 'F',
  bars: [
    { t: '(/C#3)D3:q (F#3,F3,D#3)E3:q^> F3:8[ G3:8 A3:q]', time: [4, 4], key: 0, chords: [[0, 'D', 'minor-seventh', 'm7'], [2, 'G', 'dominant', '7']] },
    { t: '(Bb3)A3:h (G3,G#3)A3:q R:q', chords: [[0, 'C', 'major-seventh', 'Maj7']] },
    { t: 'E3:8 F3:8 (A3)G3:q_ (/Eb3)D3:h', chords: [[0, ...ii('E')], [2, 'A', 'dominant', '7']] },
    { t: 'C3:w', chords: [[0, ...ii('D')]] },
  ],
}, {
  edits: [
    { label: '前打音つきの音の音高を変える（前打音は残る）', cmd: { op: 'setPitch', pick: { bar: 0, index: 1 }, pitch: { step: 'E', alter: -1, octave: 3 } } },
    { label: '前打音つきの音の前に挿入（音と一緒に前打音も動く）', cmd: { op: 'insert', pick: { bar: 1, index: 0 }, len: 960, pitch: { step: 'B', alter: 0, octave: 2 } } },
  ],
});

// TD-26: reference key, key signature and analysis key all different; a key change in the middle
await emit('TD26', {
  title: 'TD-26 基準キー・調号・分析キー', note: '調号F→D、分析用調性はDm→Bm、基準キーはB♭',
  bars: [
    { t: 'A4:8 Bb4:8 C#5:8 D5:8 E5:q F5:q', time: [4, 4], key: -1, chords: [[0, 'E', 'half-diminished', 'm7b5'], [2, 'A', 'dominant', '7', [[9, -1, 'add']]]] },
    { t: 'D5:h. C#5:q', chords: [[0, 'D', 'minor-sixth', 'm6']] },
    { t: 'F#5:8 E5:8 D5:8 C#5:8 B4:q A#4:q', key: 2, chords: [[0, 'C#', 'half-diminished', 'm7b5'], [2, 'F#', 'dominant', '7']] },
    { t: 'B4:w', chords: [[0, 'B', 'minor', 'm']] },
  ],
}, {
  baseKey: { step: 'B', alter: -1, mode: 'major' },
  analysisKeys: [{ at: 0, step: 'D', alter: 0, mode: 'minor' }, { at: 7680, step: 'B', alter: 0, mode: 'minor' }],
  edits: [
    { label: '調号が変わった後の小節を上書き（臨時記号を書き直す）', cmd: { op: 'overwrite', at: 'barStart:2', len: 480, pitch: { step: 'F', alter: 0, octave: 5 } } },
  ],
});

// TD-30: 16 full bars; insertion would need bar 17
const full = Array.from({ length: 16 }, (_, i) => ({ t: ['C4:q D4:q E4:q F4:q', 'G4:q A4:q B4:q C5:q', 'D5:q C5:q B4:q A4:q', 'G4:q F4:q E4:q D4:q'][i % 4], ...(i === 0 ? { time: [4, 4], key: 0 } : {}) }));
await emit('TD30', { title: 'TD-30 挿入で上限超過', note: '通常16小節が音で埋まっている', bars: full }, {
  edits: [
    { label: '1小節目に挿入 → 17小節目が要る → 拒否', cmd: { op: 'insert', at: 0, len: 960, pitch: { step: 'B', alter: 0, octave: 3 } }, expectError: 'limit' },
    { label: '最後の音の上書きは上限内 → 成功', cmd: { op: 'overwrite', at: 'barStart:15', len: 3840, pitch: { step: 'C', alter: 0, octave: 4 } } },
  ],
});

// MuseScore files (POC-04: X01-X05 made in MuseScore 4.7.4; POC-05: T01 = X01 for B♭ trumpet)
for (const x of ['X01', 'X02', 'X03', 'X04', 'X05']) {
  await copyFile(join(repo, 'poc-04', 'fixtures', 'musescore', x + '.mxl'), join(out, x + '.mxl'));
  manifest.push({ id: x, file: x + '.mxl', kind: 'musescore', note: 'MuseScore 4.7.4で作成（POC-04）',
    edits: [
      { label: '最初の音を半音上げる', cmd: { op: 'setPitch', pick: { firstNote: true }, semitone: 1 } },
      { label: '2小節目の頭に8分を上書き', cmd: { op: 'overwrite', at: 'barStart:1', len: 480, pitch: { step: 'G', alter: 0, octave: x === 'X03' ? 3 : 4 } } },
    ] });
}
await copyFile(join(repo, 'poc-05', 'fixtures', 'musescore', 'T01.musicxml'), join(out, 'T01.musicxml'));
manifest.push({ id: 'T01', file: 'T01.musicxml', kind: 'musescore', note: 'B♭トランペット（POC-05）。読み込み時に実音へ変換', concertOf: 'X01', edits: [] });

// TD-29: broken files (POC-04's refusals); the open score and the device DB must stay as they were
for (const [f, code] of [['Y06a.mxl', 'J10'], ['Y06b.mxl', 'J10'], ['Y06d.mxl', 'J10'], ['Y07a.mxl', 'J11'], ['Y07b.mxl', 'J11'],
  ['Y01.musicxml', 'J09'], ['Y05.musicxml', 'J12'], ['Y03a.musicxml', 'J04'], ['Y10a.musicxml', 'J02']]) {
  await copyFile(join(repo, 'poc-04', 'fixtures', 'generated', f), join(out, 'bad-' + f));
  manifest.push({ id: 'TD29-' + f.replace(/\..*/, ''), file: 'bad-' + f, kind: 'bad', expect: code });
}
await writeFile(join(out, 'manifest.json'), JSON.stringify(manifest, null, 1));
console.log(`fixtures: ${manifest.length} entries -> ${out}`);
