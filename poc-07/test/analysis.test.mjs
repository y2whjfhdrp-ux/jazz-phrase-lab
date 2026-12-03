// POC-07 automated checks (spec §5, §6). Run: cd poc-07 && npm test
// Each check returns {points, failures}; the same checks run again with deliberate mistakes (sensitivity, spec §6).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CASES, fmt } from './cases.mjs';
import { ALL as P } from '../../poc-05/test/phrases.mjs';
import * as O from './oracle.mjs';
const require = createRequire(import.meta.url);
const A = require('../analysis.js');
const T = require('../../poc-05/transpose.js');
const here = dirname(fileURLToPath(import.meta.url));
const results = { date: new Date().toISOString(), node: process.version, checks: {}, mutations: {} };

const LET = 'CDEFGAB';
const SPELLED = []; for (const s of LET) for (const a of [-1, 0, 1]) SPELLED.push({ step: s, alter: a });        // 21 roots / tonics
const NOTES = []; for (const s of LET) for (const a of [-2, -1, 0, 1, 2]) NOTES.push({ step: s, alter: a });      // 35 spellings
const KINDS = Object.keys(O.KIND_SYMBOL);
const nm = n => T.name(n, false);

// MusicXML scores read in Chromium by test/run-browser.mjs (X01–X05, T01–T03), if it has been run
const mxPath = join(here, '..', 'fixtures', 'musicxml-scores.json');
const MX = existsSync(mxPath) ? JSON.parse(readFileSync(mxPath, 'utf8')) : {};

// ---------- checks ----------
function checkCases(opts = {}) {
  let points = 0; const failures = [];
  for (const c of CASES) {
    const r = A.analyze(c.score, opts);
    const got = r.notes.map(fmt);
    if (got.length !== c.notes.length) failures.push({ id: c.id, what: 'count', got: got.length, want: c.notes.length });
    c.notes.forEach((w, i) => { points++; if (got[i] !== w) failures.push({ id: c.id, note: i, got: got[i], want: w }); });
    c.chords.forEach((w, i) => { points++; if (r.chords[i]?.roman !== w) failures.push({ id: c.id, chord: i, got: r.chords[i]?.roman, want: w }); });
    (c.keyLabels || []).forEach((w, i) => { points++; if (r.keys[i]?.label !== w) failures.push({ id: c.id, key: i, got: r.keys[i]?.label, want: w }); });
  }
  return { points, failures };
}

function checkChordGrid(opts = {}) {
  let points = 0, skipped = 0; const failures = [];
  for (const root of SPELLED) for (const kind of KINDS) for (const note of NOTES) {
    if (O.degree(root, note) === null) { skipped++; continue; } // beyond double sharps/flats (see oracle.mjs)
    const mine = A.chordDegree({ root, kind }, note, opts);
    const want = O.chordDegree(root, kind, note);
    points += 2;
    if (mine.simple !== want.simple || mine.tension !== want.tension) failures.push({ root: nm(root), kind, note: nm(note), got: mine, want });
  }
  return { points, failures, skipped };
}

function checkKeyGrid(opts = {}) {
  let points = 0, skipped = 0; const failures = [];
  for (const tonic of SPELLED) for (const mode of ['major', 'minor']) for (const note of NOTES) {
    if (O.degree(tonic, note) === null) { skipped++; continue; }
    // through analyze() so that the minor-key rule (spec ② ) is the one the app uses
    const score = { events: [{ id: 'n', at: 0, len: 960, pitch: { ...note, octave: 4 } }], chords: [], analysisKeys: [{ at: 0, ...tonic, mode }] };
    const got = A.analyze(score, opts).notes[0].keyDegree;
    const want = O.degree(tonic, note);
    points++;
    if (got !== want) failures.push({ tonic: nm(tonic), mode, note: nm(note), got, want });
  }
  return { points, failures, skipped };
}

function checkRomanGrid(opts = {}) {
  let points = 0; const failures = [];
  for (const tonic of SPELLED) for (const root of SPELLED) {
    const got = A.numeral(tonic, root, opts);
    const want = O.numeral(tonic, root);
    points++;
    if (got !== want) failures.push({ tonic: nm(tonic), root: nm(root), got, want });
  }
  // suffixes: one per kind, against spec §3.3 (written out here by hand)
  const SPEC = { 'major': '', 'minor': 'm', 'augmented': '+', 'diminished': 'dim', 'dominant': '7', 'major-seventh': '△7', 'minor-seventh': 'm7',
    'diminished-seventh': 'dim7', 'augmented-seventh': '+7', 'half-diminished': 'ø7', 'major-minor': 'm△7', 'major-sixth': '6', 'minor-sixth': 'm6',
    'dominant-ninth': '9', 'major-ninth': '△9', 'minor-ninth': 'm9', 'dominant-11th': '11', 'major-11th': '△11', 'minor-11th': 'm11',
    'dominant-13th': '13', 'major-13th': '△13', 'minor-13th': 'm13', 'suspended-second': 'sus2', 'suspended-fourth': 'sus4', 'power': '5' };
  for (const [kind, suf] of Object.entries(SPEC)) {
    points++;
    const got = A.roman({ step: 'C', alter: 0, mode: 'major' }, { root: { step: 'D', alter: 0 }, kind }, opts);
    if (got !== 'II' + suf) failures.push({ kind, got, want: 'II' + suf });
  }
  return { points, failures };
}

// Enharmonic pairs that must stay apart (PoC plan failure criterion), on every root
function checkEnharmonicPairs(opts = {}) {
  let points = 0; const failures = [];
  const PAIRS = [ // [interval a, interval b, chord kind, want a (simple/tension), want b]
    [{ steps: 1, semis: 3 }, { steps: 2, semis: 3 }, 'dominant', '♯2/♯9', '♭3/♭3'],
    [{ steps: 3, semis: 6 }, { steps: 4, semis: 6 }, 'dominant', '♯4/♯11', '♭5/♭5'],
    [{ steps: 4, semis: 8 }, { steps: 5, semis: 8 }, 'dominant', '♯5/♯5', '♭6/♭13'],
    [{ steps: 5, semis: 9 }, { steps: 6, semis: 9 }, 'diminished-seventh', '6/13', '𝄫7/𝄫7']
  ];
  for (const root of SPELLED) for (const [ia, ib, kind, wa, wb] of PAIRS) {
    const a = T.addTo(root, ia), b = T.addTo(root, ib);
    const ga = A.chordDegree({ root, kind }, a, opts), gb = A.chordDegree({ root, kind }, b, opts);
    points += 2;
    if (`${ga.simple}/${ga.tension}` !== wa) failures.push({ root: nm(root), note: nm(a), got: ga, want: wa });
    if (`${gb.simple}/${gb.tension}` !== wb) failures.push({ root: nm(root), note: nm(b), got: gb, want: wb });
  }
  return { points, failures };
}

// Spec §5.3: transposing must not change degrees, except for notes POC-05 respelled (their letter moved differently)
const ENH = { major: ['C#', 'Db', 'F#', 'Gb', 'B', 'Cb'], minor: ['G#', 'Ab', 'D#', 'Eb', 'A#', 'Bb'] };
const keysFor = s => { const m = s.baseKey.mode === 'minor' ? 'minor' : 'major'; return [...new Set([...T.DEFAULT_KEYS[m], ...ENH[m]])]; };
const shift = (a, b) => (LET.indexOf(b.step) - LET.indexOf(a.step) + 7) % 7;
function checkInvariance(scores, opts = {}) {
  let points = 0, excluded = 0, transposed = 0; const failures = [];
  for (const [id, src] of Object.entries(scores)) {
    const ra = A.analyze(src, opts);
    for (const key of keysFor(src)) {
      let res;
      try { res = T.transpose(src, { key }).score; } catch (e) { if (e.code === 'T04') continue; throw e; }
      transposed++;
      const rb = A.analyze(res, opts);
      const keyShift = i => i === null ? null : shift(src.analysisKeys[i], res.analysisKeys[i]);
      const chordShift = i => i === null ? null : shift(src.chords[i].root, res.chords[i].root);
      ra.notes.forEach((na, i) => {
        const nb = rb.notes[i];
        if (na.chordRef !== nb.chordRef || na.keyRef !== nb.keyRef) { failures.push({ id, key, note: i, what: 'ref' }); return; }
        const s = shift(na.pitch, nb.pitch);
        if (na.chordRef !== null) {
          if (s !== chordShift(na.chordRef)) excluded++;
          else { points++; if (na.chordSimple !== nb.chordSimple || na.chordTension !== nb.chordTension) failures.push({ id, key, note: i, a: fmt(na), b: fmt(nb) }); }
        }
        if (na.keyRef !== null) {
          if (s !== keyShift(na.keyRef)) excluded++;
          else { points++; if (na.keyDegree !== nb.keyDegree) failures.push({ id, key, note: i, a: fmt(na), b: fmt(nb) }); }
        }
      });
      ra.chords.forEach((ca, i) => {
        const c = src.chords[i], d = res.chords[i];
        const same = ca.keyRef === null || (shift(c.root, d.root) === keyShift(ca.keyRef) && (!c.bass || shift(c.bass, d.bass) === keyShift(ca.keyRef)));
        if (!same) { excluded++; return; }
        points++;
        if (ca.roman !== rb.chords[i].roman) failures.push({ id, key, chord: i, a: ca.roman, b: rb.chords[i].roman });
      });
    }
  }
  return { points, failures, excluded, transposed };
}

// Spec §3.6: a transposed view shows the original's degrees with the view's own pitches
function checkView(scores, opts = {}) {
  let points = 0; const failures = [];
  for (const [id, src] of Object.entries(scores)) {
    const ra = A.analyze(src, opts);
    for (const key of keysFor(src)) {
      let res;
      try { res = T.transpose(src, { key }).score; } catch (e) { if (e.code === 'T04') continue; throw e; }
      const rv = A.analyzeView(src, res, opts);
      const pitches = new Map(); for (const e of res.events) { if (e.pitch) pitches.set(e.id, T.name(e.pitch)); for (const g of e.graces || []) if (g.pitch) pitches.set(g.id, T.name(g.pitch)); }
      rv.notes.forEach((n, i) => { points++; if (fmt(n) !== fmt(ra.notes[i]) || T.name(n.pitch) !== pitches.get(n.id)) failures.push({ id, key, note: i }); });
      rv.chords.forEach((c, i) => { points++; if (c.roman !== ra.chords[i].roman) failures.push({ id, key, chord: i }); });
    }
  }
  return { points, failures };
}

// Q8 / AT-34: every tied continuation carries exactly its first note's values
function checkTies(scores, opts = {}) {
  let points = 0; const failures = [];
  for (const [id, s] of Object.entries(scores)) {
    const r = A.analyze(s, opts);
    const byId = new Map(r.notes.map(n => [n.id, n]));
    for (const n of r.notes) if (n.tiedFrom) {
      const h = byId.get(n.tiedFrom);
      points++;
      if (fmt(n) !== fmt(h) || n.chordRef !== h.chordRef || n.keyRef !== h.keyRef) failures.push({ id, note: n.id, got: fmt(n), head: fmt(h) });
    }
  }
  return { points, failures };
}

const PHRASES = { ...P, ...Object.fromEntries(CASES.map(c => [c.id, c.score])) };
const ALL_SCORES = { ...PHRASES, ...MX };
const CHECKS = {
  cases: o => checkCases(o),
  chordGrid: o => checkChordGrid(o),
  keyGrid: o => checkKeyGrid(o),
  romanGrid: o => checkRomanGrid(o),
  enharmonicPairs: o => checkEnharmonicPairs(o),
  invariance: o => checkInvariance(ALL_SCORES, o),
  ties: o => checkTies(ALL_SCORES, o),
  view: o => checkView(ALL_SCORES, o)
};
const record = (name, r) => { results.checks[name] = { points: r.points, failures: r.failures.length, excluded: r.excluded, skipped: r.skipped, transposed: r.transposed, sample: r.failures.slice(0, 10) }; return r; };

test('A01–A08: hand-written expected values (spec §5.1)', () => {
  const r = record('cases', CHECKS.cases());
  assert.deepEqual(r.failures, []);
});
test('chord degrees on 21 roots × all kinds × 35 spellings agree with Tonal (spec §5.2)', () => {
  const r = record('chordGrid', CHECKS.chordGrid());
  assert.deepEqual(r.failures.slice(0, 5), []);
});
test('key degrees on 21 tonics × major/minor × 35 spellings agree with Tonal (spec §5.2, ②)', () => {
  const r = record('keyGrid', CHECKS.keyGrid());
  assert.deepEqual(r.failures.slice(0, 5), []);
});
test('Roman numerals on 21 × 21 agree with Tonal; suffixes follow spec §3.3', () => {
  const r = record('romanGrid', CHECKS.romanGrid());
  assert.deepEqual(r.failures.slice(0, 5), []);
});
test('enharmonic pairs stay apart: ♯9/♭3, ♯11/♭5, ♯5/♭13, 13/𝄫7 (PoC plan failure criterion)', () => {
  const r = record('enharmonicPairs', CHECKS.enharmonicPairs());
  assert.deepEqual(r.failures, []);
});
test('transposing to 15 keys keeps every degree and numeral (spec §5.3)', () => {
  const r = record('invariance', CHECKS.invariance());
  assert.ok(r.points > 0);
  assert.deepEqual(r.failures.slice(0, 5), []);
});
test('a transposed view shows the original degrees with its own pitches (spec §3.6)', () => {
  const r = record('view', CHECKS.view());
  assert.ok(r.points > 0);
  assert.deepEqual(r.failures.slice(0, 5), []);
});
test('tied notes carry the values of their first note (Q8, AT-34)', () => {
  const r = record('ties', CHECKS.ties());
  assert.ok(r.points >= 3);
  assert.deepEqual(r.failures, []);
});
test('analysis does not change the score (derived data, spec §4)', () => {
  const deepFreeze = o => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); } return o; };
  let points = 0;
  for (const s of Object.values(ALL_SCORES)) {
    const before = JSON.stringify(s);
    A.analyze(deepFreeze(structuredClone(s)));
    A.analyze(s);
    points++;
    assert.equal(JSON.stringify(s), before);
  }
  results.checks.unchanged = { points, failures: 0 };
});
test('timing: analysing a 16-bar phrase (reference)', () => {
  // 16 bars: P04 (6 bars) + P01 (3) + A03 (3) + A06 (2) + A05 (3, 2 used)… simply P01 repeated to 16 bars
  const bars = 16, bar = 3840;
  const src = P.P01, n = src.measures.length;
  const s = { ...structuredClone(src), events: [], chords: [], measures: [] };
  for (let k = 0; k * n < bars; k++) {
    for (const e of src.events) s.events.push({ ...structuredClone(e), id: e.id + '_' + k, at: e.at + k * n * bar });
    for (const c of src.chords) s.chords.push({ ...structuredClone(c), at: c.at + k * n * bar });
  }
  const times = [];
  for (let i = 0; i < 200; i++) { const t = performance.now(); A.analyze(s); times.push(performance.now() - t); }
  times.sort((a, b) => a - b);
  results.checks.timing = { notes: s.events.length, runs: times.length, medianMs: +times[100].toFixed(3), maxMs: +times[199].toFixed(3) };
  assert.ok(times[100] < 50);
});

// Sensitivity (spec §6): each deliberate mistake must make at least one check fail
const MUTATIONS = ['semitoneOnly', 'noChordToneException', 'tieOwnPosition', 'naturalMinor', 'romanBySemis'];
test('sensitivity: every deliberate mistake is caught', () => {
  for (const mut of MUTATIONS) {
    const caught = {};
    for (const [name, fn] of Object.entries(CHECKS)) {
      let r; try { r = fn({ mut }); } catch (e) { r = { failures: [{ error: e.message }] }; }
      if (r.failures.length) caught[name] = r.failures.length;
    }
    results.mutations[mut] = caught;
    assert.ok(Object.keys(caught).length > 0, `mutation ${mut} was not caught`);
  }
});

after(() => {
  results.musicxml = Object.keys(MX);
  mkdirSync(join(here, '..', 'evidence'), { recursive: true });
  writeFileSync(join(here, '..', 'evidence', 'results-node.json'), JSON.stringify(results, null, 2) + '\n');
});
