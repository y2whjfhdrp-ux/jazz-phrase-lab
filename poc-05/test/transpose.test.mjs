// POC-05 automated checks (spec §6). Run: cd poc-05 && npm test
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { P01, P02, P03, P04, P05, P07, ALL } from './phrases.mjs';
import { expected } from './oracle.mjs';
const require = createRequire(import.meta.url);
const T = require('../transpose.js');
const { name, midi } = T;
const here = dirname(fileURLToPath(import.meta.url));

const results = [];
const record = (group, item, checks, mismatches) => { results.push({ group, item, checks, mismatches }); return mismatches; };
after(() => {
  mkdirSync(join(here, '..', 'evidence'), { recursive: true });
  const total = results.reduce((s, r) => s + r.checks, 0), bad = results.reduce((s, r) => s + r.mismatches.length, 0);
  writeFileSync(join(here, '..', 'evidence', 'results-node.json'), JSON.stringify({
    date: new Date().toISOString(), node: process.version, tonal: require('tonal/package.json').version,
    total, mismatches: bad, results
  }, null, 1));
});

const MAJOR12 = T.DEFAULT_KEYS.major, MINOR12 = T.DEFAULT_KEYS.minor;
const ENH_MAJOR = ['C#', 'Db', 'F#', 'Gb', 'B', 'Cb'], ENH_MINOR = ['G#', 'Ab', 'D#', 'Eb', 'A#', 'Bb'];
const pcName = n => name({ step: n.step, alter: n.alter }, false);
const pitches = s => s.events.flatMap(e => [...(e.graces || []).filter(g => g.pitch).map(g => ({ id: g.id, ...g.pitch })), ...(e.pitch ? [{ id: e.id, ...e.pitch }] : [])]);
const targetsOf = s => (s.baseKey.mode === 'minor' ? [...MINOR12, ...ENH_MINOR] : [...MAJOR12, ...ENH_MAJOR]).filter((k, i, a) => a.indexOf(k) === i);

// ---------- 1. PoC plan table: II–V–I in 12 keys (hand-written expectation) ----------
const IIVI = {
  C: 'D-7 G7 C△7', Db: 'Eb-7 Ab7 Db△7', D: 'E-7 A7 D△7', Eb: 'F-7 Bb7 Eb△7', E: 'F#-7 B7 E△7', F: 'G-7 C7 F△7',
  Gb: 'Ab-7 Db7 Gb△7', G: 'A-7 D7 G△7', Ab: 'Bb-7 Eb7 Ab△7', A: 'B-7 E7 A△7', Bb: 'C-7 F7 Bb△7', B: 'C#-7 F#7 B△7',
  'C#': 'D#-7 G#7 C#△7', 'F#': 'G#-7 C#7 F#△7', Cb: 'Db-7 Gb7 Cb△7'
};
const SUFFIX = { 'minor-seventh': '-7', dominant: '7', 'major-seventh': '△7' };
const MAJOR_FIFTHS = { C: 0, Db: -5, D: 2, Eb: -3, E: 4, F: -1, Gb: -6, G: 1, Ab: -4, A: 3, Bb: -2, B: 5, 'C#': 7, 'F#': 6, Cb: -7 };
const MINOR_FIFTHS = { C: -3, 'C#': 4, D: -1, Eb: -6, E: 1, F: -4, 'F#': 3, G: -2, 'G#': 5, A: 0, Bb: -5, B: 2, Ab: -7, 'D#': 6, 'A#': 7 };

test('1 II–V–I table, key signature and base key in 12 keys + enharmonic keys (P01)', () => {
  const bad = [];
  for (const k of Object.keys(IIVI)) {
    const r = T.transpose(P01, { key: k }).score;
    const got = r.chords.map(c => pcName(c.root) + SUFFIX[c.kind]).join(' ');
    if (got !== IIVI[k]) bad.push({ key: k, got, want: IIVI[k] });
    if (r.measures[0].key.fifths !== MAJOR_FIFTHS[k]) bad.push({ key: k, fifths: r.measures[0].key.fifths, want: MAJOR_FIFTHS[k] });
    if (pcName(r.baseKey) !== k) bad.push({ key: k, base: pcName(r.baseKey) });
    if (pcName(r.analysisKeys[0]) !== k) bad.push({ key: k, analysis: pcName(r.analysisKeys[0]) });
  }
  assert.deepEqual(record('1 II–V–I表（P01）', '15キー×（コード・調号・基準キー・分析用調性）', 15 * 4, bad), []);
});

// ---------- 2. melody spelling, hand-written for 4 keys (P01) ----------
const P01_MELODY = {
  Db: 'Eb Gb Bb Db C Cb Bb Ab | Ab A Ab Gb F Eb E F | Db C Ab G Ab F',
  E: 'F# A C# E D# D C# B | B C B A G# F# G G# | E D# B A# B G#',
  Gb: 'Ab Cb Eb Gb F Fb Eb Db | Db D Db Cb Bb Ab A Bb | Gb F Db C Db Bb',
  B: 'C# E G# B A# A G# F# | F# G F# E D# C# D D# | B A# F# E# F# D#'
};
test('2 melody spelling in Db, E, Gb, B (P01, hand-written)', () => {
  const bad = [];
  let n = 0;
  for (const [k, want] of Object.entries(P01_MELODY)) {
    const r = T.transpose(P01, { key: k }).score;
    const w = want.replace(/\|/g, '').trim().split(/\s+/);
    r.events.forEach((e, i) => { n++; if (pcName(e.pitch) !== w[i]) bad.push({ key: k, i, got: pcName(e.pitch), want: w[i] }); });
  }
  assert.deepEqual(record('2 旋律の綴り（P01、手書き）', '4キー×22音', n, bad), []);
});

// ---------- 3. minor keys (P02) ----------
const MINOR_ROOTS = {
  C: 'D G C', 'C#': 'D# G# C#', D: 'E A D', Eb: 'F Bb Eb', E: 'F# B E', F: 'G C F', 'F#': 'G# C# F#', G: 'A D G',
  'G#': 'A# D# G#', A: 'B E A', Bb: 'C F Bb', B: 'C# F# B', Ab: 'Bb Eb Ab', 'D#': 'E# A# D#', 'A#': 'B# E# A#'
};
test('3 minor II–V–I roots and key signatures (P02)', () => {
  const bad = [];
  for (const k of Object.keys(MINOR_ROOTS)) {
    const r = T.transpose(P02, { key: k }).score;
    const got = r.chords.map(c => pcName(c.root)).join(' ');
    if (got !== MINOR_ROOTS[k]) bad.push({ key: k, got, want: MINOR_ROOTS[k] });
    if (r.measures[0].key.fifths !== MINOR_FIFTHS[k]) bad.push({ key: k, fifths: r.measures[0].key.fifths, want: MINOR_FIFTHS[k] });
    if (r.measures[0].key.mode !== 'minor' || r.baseKey.mode !== 'minor') bad.push({ key: k, mode: r.baseKey.mode });
  }
  assert.deepEqual(record('3 短調（P02）', '15キー×（根音・調号・長短）', 15 * 3, bad), []);
});

test('4 displayed accidentals are rebuilt for the new key (P02 to E minor, P04 to Db)', () => {
  const bad = [];
  const accs = s => s.events.filter(e => e.pitch).map(e => e.acc ? e.acc.value : '-');
  const e = T.transpose(P02, { key: 'E' }).score;
  const wantE = ['-', '-', '-', '-', 'sharp', '-', '-', '-', /* bar2: B3->D#4 ... */ 'sharp', '-', '-', '-', '-', '-', '-', /* bar3 */ '-', '-', '-', 'sharp'];
  accs(e).forEach((a, i) => { if (a !== wantE[i]) bad.push({ case: 'P02→Em', i, got: a, want: wantE[i] }); });
  // the source has naturals in C minor (B, A) that must not survive as naturals
  if (P02.events[4].acc?.value !== 'natural') bad.push({ case: 'P02 source', got: P02.events[4].acc });
  const d = T.transpose(P04, { key: 'Db' }).score;
  // bar 2 ends with G#4 -> A natural in Db (key has Ab) -> natural; tied over into the F-major bar -> none
  if (d.events[7].acc?.value !== 'natural') bad.push({ case: 'P04→Db bar2', got: d.events[7].acc });
  if (d.events[8].acc) bad.push({ case: 'P04→Db tied over', got: d.events[8].acc });
  assert.deepEqual(record('4 臨時記号の付け直し', 'P02→Em 19音、P04→D♭ 3点', 22, bad), []);
});

// ---------- 5. independence of base key, key signature and analysis key (P03, TD-26) ----------
test('5 base key, key signature and analysis key move together but stay independent (P03)', () => {
  const bad = [];
  const a = T.transpose(P03, { key: 'A' }).score;
  const got = { base: pcName(a.baseKey), sig: a.measures[0].key.fifths, analysis: pcName(a.analysisKeys[0]), chords: a.chords.map(c => pcName(c.root)).join(' '), first: pcName(a.events[1].pitch) };
  const want = { base: 'A', sig: 4, analysis: 'D', chords: 'E A', first: 'G' };
  for (const k of Object.keys(want)) if (got[k] !== want[k]) bad.push({ k, got: got[k], want: want[k] });
  let n = 5;
  for (const k of MAJOR12) {
    const r = T.transpose(P03, { key: k }).score;
    // the three keys keep their distances on the line of fifths (or differ by exactly 12 after a fix)
    const d1 = T.fifthsOf(r.analysisKeys[0]) - T.fifthsOf(r.baseKey), d2 = r.measures[0].key.fifths - T.fifthsOf(r.baseKey);
    n += 2;
    if (![-1, 11, -13].includes(d1)) bad.push({ key: k, analysisMinusBase: d1 });
    if (![1, 13, -11].includes(d2)) bad.push({ key: k, sigMinusBase: d2 });
  }
  const cb = T.transpose(P03, { key: 'Cb' });
  n++; if (pcName(cb.score.analysisKeys[0]) !== 'Fb' || cb.report.analysisOver.length !== 1) bad.push({ Cb: pcName(cb.score.analysisKeys[0]), over: cb.report.analysisOver });
  assert.deepEqual(record('5 基準キー・調号・分析用調性の独立（P03）', 'A への移調5項目＋12キーの距離24項目', n, bad), []);
});

// ---------- 6. key changes inside the phrase (P04, TD-10) ----------
test('6 sections with 8+ accidentals are respelled with their notes (P04)', () => {
  const bad = [];
  const want = {
    Db: { keys: [-5, -1, 3], analysis: 'Db F Dm A', fixed: 1 },
    B: { keys: [5, -3, 1], analysis: 'B Eb Cm G', fixed: 1 },
    C: { keys: [0, 4, -4], analysis: 'C E C#m Ab', fixed: 0 }
  };
  for (const [k, w] of Object.entries(want)) {
    const r = T.transpose(P04, { key: k });
    const keys = r.score.measures.filter(m => m.key).map(m => m.key.fifths);
    const an = r.score.analysisKeys.map(a => pcName(a) + (a.mode === 'minor' ? 'm' : '')).join(' ');
    if (JSON.stringify(keys) !== JSON.stringify(w.keys)) bad.push({ key: k, keys, want: w.keys });
    if (an !== w.analysis) bad.push({ key: k, analysis: an, want: w.analysis });
    if (r.report.sections.length !== w.fixed) bad.push({ key: k, fixedSections: r.report.sections });
  }
  // tie from the E-major bar into the Ab-major bar keeps one spelling (B: Bb4 tied to Bb4, not A#4)
  const b = T.transpose(P04, { key: 'B' }).score;
  if (name(b.events[13].pitch) !== 'Bb4' || name(b.events[14].pitch) !== 'Bb4') bad.push({ tie: [name(b.events[13].pitch), name(b.events[14].pitch)] });
  for (const k of MAJOR12) for (const m of T.transpose(P04, { key: k }).score.measures) if (m.key && Math.abs(m.key.fifths) > 7) bad.push({ key: k, fifths: m.key.fifths });
  assert.deepEqual(record('6 途中の転調と区間の直し（P04）', '3キー×3項目＋タイ＋12キー×3区間', 9 + 1 + 36, bad), []);
});

// ---------- 7. slash chords, grace notes, existing double sharps (P05) ----------
test('7 slash chords, graces and double sharps (P05)', () => {
  const bad = [];
  const id = T.transpose(P05, { key: 'G#' }).score;
  if (JSON.stringify(pitches(id)) !== JSON.stringify(pitches(P05))) bad.push({ identity: 'notes changed' });
  const cases = {
    A: { notes: 'G# A C E G# A B C E D# E', chords: 'A F/A G E C/E' },
    G: { notes: 'F# G Bb D F# G A Bb D C# D', chords: 'G Eb/G F D Bb/D' }
  };
  for (const [k, w] of Object.entries(cases)) {
    const r = T.transpose(P05, { key: k }).score;
    const notes = pitches(r).map(pcName).join(' ');
    const chords = r.chords.map(c => pcName(c.root) + (c.bass ? '/' + pcName(c.bass) : '')).join(' ');
    if (notes !== w.notes) bad.push({ key: k, notes, want: w.notes });
    if (chords !== w.chords) bad.push({ key: k, chords, want: w.chords });
    if (JSON.stringify(r.chords.map(c => c.degrees || null)) !== JSON.stringify(P05.chords.map(c => c.degrees || null))) bad.push({ key: k, degrees: 'changed' });
  }
  // a new double sharp is simplified (P01 to E: D# -> F## -> G), and reported
  const e = T.transpose(P01, { key: 'E' });
  if (!e.report.simplified.some(s => s.from === 'F##4' && s.to === 'G4')) bad.push({ simplified: e.report.simplified });
  assert.deepEqual(record('7 分数コード・前打音・元からのダブル♯（P05）', '同一キー＋2キー×3項目＋簡略化の報告', 8, bad), []);
});

// ---------- 8. enharmonic key pairs (P06) ----------
test('8 enharmonic keys chosen by name: same pitches, different spelling (P06)', () => {
  const bad = [];
  let n = 0;
  for (const [src, pairs] of [[P01, [['C#', 'Db'], ['F#', 'Gb'], ['B', 'Cb']]], [P02, [['G#', 'Ab'], ['D#', 'Eb'], ['A#', 'Bb']]]]) {
    for (const [a, b] of pairs) {
      const ra = T.transpose(src, { key: a }).score, rb = T.transpose(src, { key: b }).score;
      const pa = pitches(ra), pb = pitches(rb);
      pa.forEach((p, i) => { n++; if (midi(p) !== midi(pb[i])) bad.push({ pair: [a, b], i, a: name(p), b: name(pb[i]) }); });
      n += 2;
      if (pcName(ra.baseKey) !== a || pcName(rb.baseKey) !== b) bad.push({ pair: [a, b], base: [pcName(ra.baseKey), pcName(rb.baseKey)] });
      if (ra.measures[0].key.fifths - rb.measures[0].key.fifths !== 12) bad.push({ pair: [a, b], fifths: [ra.measures[0].key.fifths, rb.measures[0].key.fifths] });
      const sameName = pa.filter((p, i) => name(p) === name(pb[i])).length;
      n++; if (sameName > pa.length / 4) bad.push({ pair: [a, b], sameNames: sameName });
    }
  }
  assert.deepEqual(record('8 異名同音のキー（P06）', '6組', n, bad), []);
});

// ---------- 9. cross-check with Tonal, all phrases x all targets ----------
test('9 every note, chord, key and analysis key agrees with Tonal', () => {
  const bad = [];
  let n = 0;
  for (const [pid, s] of Object.entries(ALL)) for (const k of targetsOf(s)) {
    const r = T.transpose(s, { key: k });
    const x = expected(s, k);
    const eq = (a, b) => a && b && a.step === b.step && a.alter === b.alter && (a.octave === undefined || a.octave === b.octave);
    n++; if (r.report.interval.semis !== x.semitones) bad.push({ pid, k, semis: r.report.interval.semis, tonal: x.interval });
    const got = pitches(r.score);
    x.notes.forEach((w, i) => { n++; if (!eq(got[i], w)) bad.push({ pid, k, id: w.id, got: got[i] && name(got[i]), tonal: name(w) }); });
    x.chords.forEach((w, i) => {
      n++; if (!eq(r.score.chords[i].root, w.root)) bad.push({ pid, k, chord: i, got: pcName(r.score.chords[i].root), tonal: pcName(w.root) });
      if (w.bass) { n++; if (!eq(r.score.chords[i].bass, w.bass)) bad.push({ pid, k, bass: i }); }
    });
    const keys = r.score.measures.filter(m => m.key).map(m => m.key.fifths);
    n++; if (JSON.stringify(keys) !== JSON.stringify(x.keys)) bad.push({ pid, k, keys, tonal: x.keys });
    x.analysis.forEach((w, i) => { n++; if (!eq(r.score.analysisKeys[i], w)) bad.push({ pid, k, analysis: i, got: pcName(r.score.analysisKeys[i]), tonal: pcName(w) }); });
    n++; if (!eq(r.score.baseKey, x.base)) bad.push({ pid, k, base: pcName(r.score.baseKey) });
  }
  assert.deepEqual(record('9 Tonalとの答え合わせ', 'P01〜P05・P07×15キー', n, bad.slice(0, 50)), []);
});

// ---------- 10. pitch is kept, diatonic stays diatonic, chord degree vs analysis key is kept ----------
function invariants(s, r, iv) {
  const bad = []; let n = 0;
  const src = pitches(s), got = pitches(r.score);
  const keyAt = (sc, at) => { let f = 0; for (const m of sc.measures) if (m.key && m.at <= at) f = m.key.fifths; return T.keyAlters(f); };
  const atOf = new Map(); for (const e of s.events) { atOf.set(e.id, e.at); for (const g of e.graces || []) atOf.set(g.id, e.at); }
  const simplified = new Set(r.report.simplified.map(x => x.to));
  const tieStops = new Set(s.events.filter(e => e.tie?.stop).map(e => e.id));
  src.forEach((p, i) => {
    n++; if (midi(got[i]) !== midi(p) + iv.semis) bad.push({ id: p.id, src: name(p), got: name(got[i]) });
    const at = atOf.get(p.id);
    const tiedCopy = tieStops.has(p.id); // a tied-over note keeps the spelling of the note it continues (spec §3.3)
    if (p.alter === keyAt(s, at)[p.step] && !tiedCopy) { n++; if (got[i].alter !== keyAt(r.score, at)[got[i].step] && !simplified.has(name(got[i]))) bad.push({ id: p.id, diatonic: name(p), got: name(got[i]) }); }
  });
  const anAt = (sc, at) => { let a = sc.analysisKeys[0]; for (const x of sc.analysisKeys) if (x.at <= at) a = x; return a; };
  const degree = (root, key) => [((T.LETTERS.indexOf(root.step) - T.LETTERS.indexOf(key.step)) % 7 + 7) % 7, ((T.pc(root) - T.pc(key)) % 12 + 12) % 12].join(',');
  s.chords.forEach((c, i) => { n++; if (degree(c.root, anAt(s, c.at)) !== degree(r.score.chords[i].root, anAt(r.score, c.at)) && !simplified.has(pcName(r.score.chords[i].root) + '4')) bad.push({ chord: i }); });
  return { n, bad };
}
test('10 pitch kept, diatonic notes stay diatonic, chord degree kept', () => {
  const bad = []; let n = 0;
  for (const [pid, s] of Object.entries(ALL)) for (const k of targetsOf(s)) {
    const r = T.transpose(s, { key: k });
    const v = invariants(s, r, r.report.interval);
    n += v.n; for (const b of v.bad) bad.push({ pid, k, ...b });
  }
  assert.deepEqual(record('10 音高の保持・幹音・度数の整合', '全フレーズ×15キー', n, bad.slice(0, 50)), []);
});

// ---------- 11. the original is never modified ----------
function deepFreeze(o) { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); } return o; }
test('11 temporary transposition and respelling never touch the original', () => {
  const bad = []; let n = 0;
  for (const [pid, s0] of Object.entries(ALL)) {
    const s = deepFreeze(structuredClone(s0));
    const before = JSON.stringify(s);
    for (const k of targetsOf(s)) {
      n++;
      try {
        const r = T.transpose(s, { key: k, octave: 1 });
        const p = pitches(r.score)[0];
        const alt = T.enharmonics(p).find(c => c.step !== p.step);
        T.respell(r.score, { kind: 'note', id: p.id }, alt);
      } catch (e) { bad.push({ pid, k, error: e.message }); }
      if (JSON.stringify(s) !== before) bad.push({ pid, k, changed: true });
    }
  }
  assert.deepEqual(record('11 正本の保持', '凍結した正本で全フレーズ×15キー', n, bad), []);
});

// ---------- 12. overwrite and save-as with mastery choice ----------
test('12 overwrite and save as (mastery keep / reset)', () => {
  const bad = [];
  const st = T.createStore();
  const id = T.addPhrase(st, P01, { level: 3, history: ['2026-12-01'] });
  const before = JSON.stringify(st.phrases.get(id));
  let v = T.openTransposed(st, id, { key: 'Eb' });
  v = T.respellInView(v, { kind: 'note', id: 'n6' }, { step: 'C', alter: 1 }); // n6 is Bb4 in C -> Db5 in Eb -> respelled C#5
  if (JSON.stringify(st.phrases.get(id)) !== before) bad.push({ step: 'view changed the store' });
  const keep = T.commit(st, v, { mode: 'saveAs', mastery: 'keep', title: 'P01 in Eb' });
  const reset = T.commit(st, v, { mode: 'saveAs', mastery: 'reset' });
  if (JSON.stringify(st.phrases.get(id)) !== before) bad.push({ step: 'save as changed the original' });
  if (st.phrases.get(keep).mastery.level !== 3 || st.phrases.get(reset).mastery.level !== 0) bad.push({ mastery: [st.phrases.get(keep).mastery, st.phrases.get(reset).mastery] });
  if (st.phrases.get(keep).score.baseKey.step !== 'E' || st.phrases.get(keep).score.baseKey.alter !== -1) bad.push({ base: st.phrases.get(keep).score.baseKey });
  const respelled = st.phrases.get(keep).score.events.find(e => e.id === 'n6').pitch;
  if (name(respelled) !== 'C#5') bad.push({ respellSaved: name(respelled) });
  try { T.commit(st, v, { mode: 'saveAs' }); bad.push({ step: 'save as without mastery choice accepted' }); } catch (e) { if (e.code !== 'T07') bad.push({ error: e.message }); }
  const over = T.commit(st, v, { mode: 'overwrite' });
  const ph = st.phrases.get(id);
  if (over !== id || ph.mastery.level !== 3 || ph.score.baseKey.alter !== -1 || name(ph.score.events.find(e => e.id === 'n6').pitch) !== 'C#5') bad.push({ overwrite: ph.score.baseKey });
  if (st.phrases.size !== 3) bad.push({ phrases: st.phrases.size });
  assert.deepEqual(record('12 上書き・別名保存', '9項目', 9, bad), []);
});

// ---------- 13. octave: manual and automatic ----------
test('13 octave shift, manual and automatic (P07, trombone E2–F5)', () => {
  const bad = [];
  const range = { low: 40, high: 77 };
  const up = T.transpose(P07, { key: 'F', octave: 1 });
  const auto = T.transpose(P07, { key: 'F', octave: { auto: range } });
  const none = T.transpose(P07, { key: 'F' });
  if (none.report.interval.semis !== 5) bad.push({ none: none.report.interval });
  if (up.report.interval.semis !== 17) bad.push({ up: up.report.interval });
  if (auto.report.octave !== -1) bad.push({ autoOctave: auto.report.octave });
  // whole phrase moves by the same amount, so every melodic interval is kept
  for (const r of [up, auto, none]) {
    const a = pitches(P07).map(midi), b = pitches(r.score).map(midi);
    for (let i = 1; i < a.length; i++) if (a[i] - a[i - 1] !== b[i] - b[i - 1]) bad.push({ octave: r.report.octave, i });
  }
  const inRange = r => pitches(r.score).map(midi).filter(m => m >= range.low && m <= range.high).length;
  if (inRange(auto) < inRange(none)) bad.push({ autoWorse: [inRange(auto), inRange(none)] });
  // a phrase already in range is not moved
  if (T.transpose(P01, { key: 'C', octave: { auto: { low: 50, high: 80 } } }).report.octave !== 0) bad.push({ inRangeMoved: true });
  assert.deepEqual(record('13 オクターブ（P07、トロンボーンE2〜F5）', '手動・自動・音程関係', 3 + 3 * 9 + 2, bad), []);
});

// ---------- 14. manual respelling ----------
test('14 manual respelling keeps the pitch and refuses a different pitch', () => {
  const bad = [];
  const r = T.transpose(P01, { key: 'E' }).score;
  const id = r.events[14].id; // D# -> simplified G in E; respell to F##
  if (name(r.events[14].pitch) !== 'G4') bad.push({ start: name(r.events[14].pitch) });
  const cands = T.enharmonics(r.events[14].pitch).map(p => name(p)).join(' ');
  if (cands !== 'F##4 G4 Abb4') bad.push({ cands });
  const s2 = T.respell(r, { kind: 'note', id }, { step: 'F', alter: 2 });
  const p = s2.events[14];
  if (name(p.pitch) !== 'F##4' || midi(p.pitch) !== midi(r.events[14].pitch) || p.acc?.value !== 'double-sharp') bad.push({ respelled: name(p.pitch), acc: p.acc });
  try { T.respell(r, { kind: 'note', id }, { step: 'A', alter: 0 }); bad.push({ refused: false }); } catch (e) { if (e.code !== 'T06') bad.push({ error: e.message }); }
  const c = T.respell(r, { kind: 'chord', index: 0, part: 'root' }, { step: 'G', alter: -1 });
  if (pcName(c.chords[0].root) !== 'Gb') bad.push({ chord: pcName(c.chords[0].root) });
  if (s2.transposedFrom.respell.length !== 1) bad.push({ log: s2.transposedFrom.respell });
  // respelling a grace note
  const g = T.transpose(P05, { key: 'A' }).score;
  const g2 = T.respell(g, { kind: 'note', id: g.events[0].graces[0].id }, { step: 'A', alter: -1 });
  if (name(g2.events[0].graces[0].pitch) !== 'Ab4') bad.push({ grace: name(g2.events[0].graces[0].pitch) });
  assert.deepEqual(record('14 手動の綴り直し', '7項目', 7, bad), []);
});

// ---------- 15. transposing by semitones ----------
test('15 transposing by a number of semitones', () => {
  const bad = [];
  const cases = [[P01, 2, 'D', 2], [P01, -10, 'D', -10], [P01, 1, 'Db', 1], [P01, 6, 'Gb', 6], [P01, -6, 'Gb', -6], [P01, 0, 'C', 0], [P01, 12, 'C', 12], [P02, 1, 'C#', 1], [P02, 8, 'G#', 8]];
  for (const [s, n, k, semis] of cases) {
    const r = T.transpose(s, { semis: n });
    if (pcName(r.score.baseKey) !== k || r.report.interval.semis !== semis) bad.push({ n, got: pcName(r.score.baseKey), semis: r.report.interval.semis, want: [k, semis] });
  }
  // a whole number of octaves keeps the base key's own spelling
  const cs = T.transpose(T.transpose(P01, { key: 'C#' }).score, { semis: 0 }).score;
  if (pcName(cs.baseKey) !== 'C#') bad.push({ keepSpelling: pcName(cs.baseKey) });
  // 12 semitone steps give the 12 default keys
  const all = Array.from({ length: 12 }, (_, i) => pcName(T.transpose(P01, { semis: i }).score.baseKey)).join(' ');
  if (all !== MAJOR12.join(' ')) bad.push({ all });
  assert.deepEqual(record('15 半音数での移調', '11項目', 11, bad), []);
});

// ---------- 16. transposing-instrument intervals ----------
test('16 transposing instrument intervals and labels', () => {
  const bad = [];
  const cases = [
    [{ diatonic: -1, chromatic: -2 }, -2, 'B♭管', '長2度下'],
    [{ diatonic: -5, chromatic: -9 }, -9, 'E♭管', '長6度下'],
    [{ diatonic: -1, chromatic: -2, octaveChange: -1 }, -14, 'B♭管', '長9度下'],
    [{ diatonic: -5, chromatic: -9, octaveChange: -1 }, -21, 'E♭管', '長13度下'],
    [{ diatonic: -4, chromatic: -7 }, -7, 'F管', '完全5度下']
  ];
  for (const [t, semis, label, ivl] of cases) {
    const iv = T.instrumentInterval(t);
    if (iv.semis !== semis || T.instrumentLabel(t) !== label || T.intervalLabel(iv) !== ivl) bad.push({ t, got: [iv.semis, T.instrumentLabel(t), T.intervalLabel(iv)] });
  }
  try { T.instrumentInterval({ diatonic: -1, chromatic: -7 }); bad.push({ invalidAccepted: true }); } catch (e) { if (e.code !== 'J07') bad.push({ error: e.message }); }
  assert.deepEqual(record('16 移調楽器の音程', '5楽器＋不正1', 6, bad), []);
});

// ---------- 17. sensitivity: each deliberate bug must be caught ----------
test('17 sensitivity: deliberate bugs are detected', () => {
  const out = [];
  const shifted = (s, o) => { const p = T.plan(s, o); const r = T.applyInterval(s, { steps: p.interval.steps + 1, semis: p.interval.semis }); r.score.baseKey = p.target; r.report.interval = p.interval; return r; };
  const variants = {
    '文字の進め方を1つずらす': shifted,
    'ダブル♯♭の直しを外す': (s, o) => { const p = T.plan(s, o); const r = T.applyInterval(s, p.interval, { noSimplify: true }); r.score.baseKey = p.target; r.report.interval = p.interval; return r; },
    '区間の直しを外す': (s, o) => { const p = T.plan(s, o); const r = T.applyInterval(s, p.interval, { noSectionFix: true }); r.score.baseKey = p.target; r.report.interval = p.interval; return r; },
    'タイの綴り合わせを外す': (s, o) => { const p = T.plan(s, o); const r = T.applyInterval(s, p.interval, { noTieFollow: true }); r.score.baseKey = p.target; r.report.interval = p.interval; return r; },
    '臨時記号の付け直しを外す': (s, o) => { const p = T.plan(s, o); const r = T.applyInterval(s, p.interval, { keepAccidentals: true }); r.score.baseKey = p.target; r.report.interval = p.interval; return r; }
  };
  for (const [label, fn] of Object.entries(variants)) {
    let caught = 0;
    for (const [pid, s] of Object.entries(ALL)) for (const k of targetsOf(s)) {
      const r = fn(s, { key: k });
      const x = expected(s, k);
      const got = pitches(r.score);
      if (x.notes.some((w, i) => got[i].step !== w.step || got[i].alter !== w.alter)) caught++;
      else if (JSON.stringify(r.score.measures.filter(m => m.key).map(m => m.key.fifths)) !== JSON.stringify(x.keys)) caught++;
    }
    // accidentals: compare with the real transposer
    if (label === '臨時記号の付け直しを外す') {
      caught = 0;
      for (const [pid, s] of Object.entries(ALL)) for (const k of targetsOf(s)) {
        const a = JSON.stringify(fn(s, { key: k }).score.events.map(e => e.acc || null)), b = JSON.stringify(T.transpose(s, { key: k }).score.events.map(e => e.acc || null));
        if (a !== b) caught++;
      }
    }
    out.push({ label, caughtCases: caught });
  }
  const bad = out.filter(o => o.caughtCases === 0);
  assert.deepEqual(record('17 感度の確認', out.map(o => `${o.label}：${o.caughtCases}件で検出`).join('、'), out.length, bad), []);
});
