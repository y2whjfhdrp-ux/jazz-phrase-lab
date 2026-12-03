// POC-06 stage A (spec §6): timeline.js against expectations written by hand / from simple formulas.
// Usage: cd poc-06 && npm test   (writes evidence/results-node.json)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const TL = require('../timeline.js');
const Q = require('../phrases.js');
const here = dirname(fileURLToPath(import.meta.url));

const BPMS = [40, 120, 180, 240, 320];
const SWINGS = [0.5, 0.6, 2 / 3, 0.75];
const TOL = 1e-5; // 0.01 ms
const results = [];
let points = 0;

// expected rows: [midi or note name, time, dur?]
const NAMES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const midi = s => { const m = /^([A-G])(#|b)?(\d)$/.exec(s); return 12 * (+m[3] + 1) + NAMES[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0); };

// Returns a list of mismatch strings (empty = pass)
function compare(items, expected, label) {
  const bad = [];
  if (items.length !== expected.length) bad.push(`${label}: count ${items.length} != ${expected.length}`);
  expected.forEach((e, i) => {
    const it = items[i];
    if (!it) return;
    points++;
    if (e.midi !== undefined && it.midi !== e.midi) bad.push(`${label}[${i}] midi ${it.midi} != ${e.midi}`);
    if (Math.abs(it.time - e.time) > TOL) bad.push(`${label}[${i}] time ${it.time.toFixed(6)} != ${e.time.toFixed(6)}`);
    if (e.dur !== undefined && Math.abs(it.dur - e.dur) > TOL) bad.push(`${label}[${i}] dur ${it.dur.toFixed(6)} != ${e.dur.toFixed(6)}`);
    if (e.vel !== undefined && Math.abs(it.vel - e.vel) > TOL) bad.push(`${label}[${i}] vel ${it.vel} != ${e.vel}`);
    if (e.strong !== undefined && it.strong !== e.strong) bad.push(`${label}[${i}] strong ${it.strong} != ${e.strong}`);
  });
  return bad;
}
const rows = (list, q) => list.map(([n, t, d, extra]) => ({ midi: midi(n), time: t * q, ...(d !== undefined ? { dur: d * q } : {}), ...(extra || {}) }));

// ---------- the checks (each returns mismatches; run normally and with each mutant) ----------
const checks = {
  // Q01: BPM 5 × swing 4. k-th eighth: beat floor(k/2), offbeat at r of the beat
  Q01(mutate) {
    const bad = [];
    const pitches = 'D4 F4 A4 C5 B4 G4 F4 D4 G3 B3 D4 F4 E4 C4 D4 B3'.split(' ');
    for (const bpm of BPMS) for (const r of SWINGS) {
      const q = 60 / bpm;
      const tl = TL.build(Q.Q01, { bpm, swing: r, mutate });
      const exp = pitches.map((p, k) => ({ midi: midi(p), time: q * (Math.floor(k / 2) + (k % 2) * r), dur: q * (k % 2 ? 1 - r : r) }));
      exp.push({ midi: midi('C4'), time: 8 * q, dur: 4 * q });
      // repeated pitch D4->D4? none adjacent in Q01
      bad.push(...compare(tl.notes, exp, `Q01 ${bpm}/${r.toFixed(3)}`));
      if (Math.abs(tl.passLen - 12 * q) > TOL) bad.push(`Q01 passLen ${tl.passLen}`);
    }
    return bad;
  },
  // Q02 at 120, r = 2/3 (hand calculated, in quarters)
  Q02(mutate) {
    const tl = TL.build(Q.Q02, { bpm: 120, swing: 2 / 3, mutate });
    return compare(tl.notes, rows([
      ['C4', 0, 1 / 3], ['D4', 1 / 3, 1 / 3], ['E4', 2 / 3, 1 / 6], ['F4', 5 / 6, 1 / 6],
      ['G4', 1, 5 / 6], ['A4', 1 + 5 / 6, 1 / 6], ['B4', 2 + 2 / 3, 1], ['C5', 3 + 2 / 3, 1 / 3], ['A4', 4, 4]], 0.5), 'Q02');
  },
  // Q03 at 100, r = 0.75: triplets keep even positions; the plain eighths swing
  Q03(mutate) {
    const tl = TL.build(Q.Q03, { bpm: 100, swing: 0.75, mutate });
    return compare(tl.notes, rows([
      ['E4', 0, 2 / 3], ['F4', 2 / 3, 2 / 3], ['G4', 4 / 3, 2 / 3], ['A4', 2, 1 / 3], ['G4', 7 / 3, 1 / 3], ['F4', 8 / 3, 1 / 3],
      ['E4', 3, 0.75], ['D4', 3.75, 0.25], ['C4', 4, 4]], 0.6), 'Q03');
  },
  // Q04 at 120 even: 3-way tie sounds once; repeated G4 is cut 15 ms early and re-attacked; A4~A4 once
  Q04(mutate) {
    const q = 0.5, g = TL.SAME_PITCH_GAP;
    const tl = TL.build(Q.Q04, { bpm: 120, swing: 0.5, mutate });
    const exp = rows([['C4', 0, 1], ['E4', 1, 1], ['G4', 2], ['G4', 5.5, 0.5], ['A4', 6, 1], ['B4', 7, 1], ['C5', 8, 4]], q);
    exp[2].dur = 3.5 * q - g;
    return compare(tl.notes, exp, 'Q04');
  },
  // Q05 graces at 120 and 240 even
  Q05(mutate) {
    const bad = [];
    for (const bpm of [120, 240]) {
      const q = 60 / bpm, G = 0.05;
      const tl = TL.build(Q.Q05, { bpm, swing: 0.5, mutate });
      const b16 = 0.25 * q, each = Math.min(G, b16 / 2);
      const e3 = Math.min(G, q / 2 / 3);
      const exp = [
        { midi: midi('D4'), time: 0, dur: Math.min(G, q / 2) }, { midi: midi('C4'), time: Math.min(G, q / 2), dur: q - Math.min(G, q / 2) },
        { midi: midi('F4'), time: q, dur: e3 }, { midi: midi('G4'), time: q + e3, dur: e3 }, { midi: midi('A4'), time: q + 2 * e3, dur: e3 },
        { midi: midi('E4'), time: q + 3 * e3, dur: q - 3 * e3 },
        { midi: midi('C5'), time: 2 * q, dur: each }, { midi: midi('B4'), time: 2 * q + each, dur: b16 - each },
        { midi: midi('A4'), time: 2.25 * q, dur: 0.25 * q }, { midi: midi('G4'), time: 2.5 * q, dur: 0.5 * q },
        { midi: midi('F4'), time: 3 * q, dur: q }, { midi: midi('E4'), time: 4 * q, dur: 4 * q }];
      bad.push(...compare(tl.notes, exp, `Q05 ${bpm}`));
    }
    return bad;
  },
  // Q06: beat unit (④), swing only in simple meters (③), clicks per bar; ⑧ quarter speed fixed by the first bar
  Q06(mutate) {
    const bad = [];
    const unitQ = { '2/2': 2, '6/8': 1.5, '9/8': 1.5, '12/8': 1.5, '7/8': 0.5 };
    const clicksPerBar = { '2/2': 2, '2/4': 2, '3/4': 3, '4/4': 4, '5/4': 5, '7/4': 7, '6/8': 2, '7/8': 7, '9/8': 3, '12/8': 4 };
    const swung = new Set(['2/2', '2/4', '3/4', '4/4', '5/4', '7/4']);
    const r = 2 / 3;
    for (const m of Q.METERS) {
      const tl = TL.build(Q.Q06single[m], { bpm: 120, swing: r, countIn: 1, mutate });
      const q = 60 / 120 / (unitQ[m] || 1);
      if (Math.abs(tl.qSec - q) > TOL) bad.push(`Q06 ${m} qSec ${tl.qSec} != ${q}`);
      const n = tl.notes.length;
      const exp = Array.from({ length: n }, (_, k) => ({ time: q * (Math.floor(k / 2) + (k % 2) * (swung.has(m) ? r : 0.5)) }));
      bad.push(...compare(tl.notes, exp, `Q06 ${m}`));
      const unitSec = q * (unitQ[m] || 1);
      bad.push(...compare(tl.clicks, Array.from({ length: clicksPerBar[m] }, (_, j) => ({ time: j * unitSec, strong: j === 0 })), `Q06 clicks ${m}`));
      bad.push(...compare(tl.countIn, Array.from({ length: clicksPerBar[m] }, (_, j) => ({ time: j * unitSec, strong: j === 0 })), `Q06 count-in ${m}`));
    }
    // ⑧: the ten meters in a row; first bar 2/2 at half = 120 -> quarter = 0.25 s everywhere
    const tl = TL.build(Q.Q06, { bpm: 120, swing: 0.5, mutate });
    const q = 0.25; let at = 0; const exp = [];
    for (const m of Q.METERS) { const [a, b] = m.split('/').map(Number); for (let k = 0; k < a * 8 / b; k++) exp.push({ time: (at + k * 0.5) * q }); at += a * 4 / b; }
    bad.push(...compare(tl.notes, exp, 'Q06 all'));
    if (JSON.stringify(tl.swingBars) !== JSON.stringify(Q.METERS.map(() => false))) bad.push('Q06 swingBars with Even must be all false');
    const tlS = TL.build(Q.Q06, { bpm: 120, swing: r, mutate });
    if (JSON.stringify(tlS.swingBars) !== JSON.stringify(Q.METERS.map(m => swung.has(m)))) bad.push('Q06 swingBars ' + tlS.swingBars);
    return bad;
  },
  // Q07: eighth pickup counted from the end of the bar; it enters inside the last count-in bar
  Q07(mutate) {
    const bad = [];
    for (const [ci, r] of [[0, 0.5], [1, 0.5], [1, 2 / 3], [2, 2 / 3]]) {
      const q = 0.5;
      const tl = TL.build(Q.Q07, { bpm: 120, swing: r, countIn: ci, mutate });
      const pick = (1 - r) * q;                      // the pickup eighth is an offbeat
      const start = ci ? ci * 4 * q - pick : 0;
      const exp = [{ midi: midi('G4'), time: 0, dur: pick }];
      'C5 B4 A4 G4'.split(' ').forEach((p, k) => exp.push({ midi: midi(p), time: pick + q * (Math.floor(k / 2) + (k % 2) * r) }));
      exp.push({ midi: midi('F4'), time: pick + 2 * q }, { midi: midi('E4'), time: pick + 3 * q }, { midi: midi('C4'), time: pick + 4 * q });
      bad.push(...compare(tl.notes, exp, `Q07 ci${ci} r${r.toFixed(2)}`));
      if (Math.abs(tl.musicStart - start) > TOL) bad.push(`Q07 ci${ci} musicStart ${tl.musicStart} != ${start}`);
      if (tl.countIn.length !== ci * 4) bad.push(`Q07 count-in clicks ${tl.countIn.length}`);
      // metronome of the pickup bar: no click (it starts on an offbeat), then 4 per bar
      if (tl.clicks.length !== 8 || Math.abs(tl.clicks[0].time - pick) > TOL) bad.push(`Q07 clicks ${tl.clicks.length} first ${tl.clicks[0]?.time}`);
    }
    return bad;
  },
  // Q08: loop ranges (⑥)
  Q08(mutate) {
    const bad = [], q = 0.5;
    const L1 = TL.build(Q.Q08, { bpm: 120, swing: 0.5, loop: Q.Q08loops.L1, mutate });
    bad.push(...compare(L1.notes, rows([['G4', 0, 2], ['F4', 2, 1], ['E4', 3, 1], ['D4', 4, 2], ['C4', 6, 2]], q), 'Q08 L1'));
    if (Math.abs(L1.passLen - 8 * q) > TOL) bad.push('Q08 L1 passLen ' + L1.passLen);
    if (!L1.notes[0]?.reattack) bad.push('Q08 L1 first note must be a re-attack');
    const L2 = TL.build(Q.Q08, { bpm: 120, swing: 0.5, loop: Q.Q08loops.L2, mutate });
    bad.push(...compare(L2.notes, rows([['G4', 0, 3.5], ['F4', 3.5, 1], ['E4', 4.5, 0.5]], q), 'Q08 L2'));
    if (Math.abs(L2.passLen - 5 * q) > TOL) bad.push('Q08 L2 passLen ' + L2.passLen);
    const L3 = TL.build(Q.Q08, { bpm: 120, swing: 0.5, loop: Q.Q08loops.L3, mutate });
    bad.push(...compare(L3.notes, rows([['A4', 0, 1], ['G4', 1, 5], ['F4', 6, 1], ['E4', 7, 1]], q), 'Q08 L3'));
    // seamless passes: flatten 3 passes and check intervals at the seam
    const flat = TL.flatten(L1, { passes: 3 }).filter(x => x.kind === 'note');
    const exp = [];
    for (let k = 0; k < 3; k++) for (const [n, t] of [['G4', 0], ['F4', 2], ['E4', 3], ['D4', 4], ['C4', 6]]) exp.push({ midi: midi(n), time: (8 * k + t) * q });
    bad.push(...compare(flat, exp, 'Q08 L1 x3'));
    const full = TL.build(Q.Q08, { bpm: 120, swing: 0.5, mutate });
    bad.push(...compare(full.notes, rows([['C4', 0, 1], ['D4', 1, 1], ['E4', 2, 1], ['F4', 3, 1], ['A4', 4, 1], ['G4', 5, 5], ['F4', 10, 1], ['E4', 11, 1], ['D4', 12, 2], ['C4', 14, 2]], q), 'Q08 full'));
    return bad;
  },
  Q09(mutate) {
    const tl = TL.build(Q.Q09, { bpm: 120, swing: 0.5, mutate });
    const V = TL.VEL;
    return compare(tl.notes, rows([['C4', 0, 0.5, { vel: V.normal }], ['D4', 1, 1, { vel: V.accent }], ['E4', 2, 1, { vel: V.normal }], ['F4', 3, 1, { vel: V.normal }], ['G4', 4, 4, { vel: V.normal }]], 0.5), 'Q09');
  },
  // Q10 looped for more than 5 minutes at 120: pass k starts exactly at 32 k seconds
  Q10(mutate) {
    const tl = TL.build(Q.Q10, { bpm: 120, swing: 2 / 3, loop: { from: 0, to: 16 * 3840 }, mutate });
    const bad = [];
    if (Math.abs(tl.passLen - 32) > TOL) bad.push('Q10 passLen ' + tl.passLen);
    const flat = TL.flatten(tl, { passes: 10 }).filter(x => x.kind === 'note');
    if (flat.length !== 1280) bad.push('Q10 notes ' + flat.length);
    flat.forEach((n, i) => { points++; const k = i % 8, bar = Math.floor(i / 8); const t = bar * 2 + 0.5 * (Math.floor(k / 2) + (k % 2) * 2 / 3); if (Math.abs(n.time - t) > TOL) bad.push(`Q10[${i}] ${n.time} != ${t}`); });
    return bad.slice(0, 5);
  }
};

const MUTANTS = { swingTuplets: 'Q03', retie: 'Q04', pickupFromStart: 'Q07', graceBefore: 'Q05', noReattack: 'Q08' };

for (const [name, fn] of Object.entries(checks)) {
  test(name, () => {
    const before = points;
    const bad = fn([]);
    results.push({ id: name, pass: bad.length === 0, points: points - before, mismatches: bad.slice(0, 20) });
    assert.deepEqual(bad, []);
  });
}

test('sensitivity: each mutant is detected', () => {
  const out = [];
  for (const [m, expectIn] of Object.entries(MUTANTS)) {
    const failing = Object.entries(checks).filter(([, fn]) => fn([m]).length > 0).map(([k]) => k);
    out.push({ mutant: m, failing, detected: failing.includes(expectIn) });
  }
  results.push({ id: 'sensitivity', pass: out.every(o => o.detected), mutants: out });
  assert.ok(out.every(o => o.detected), JSON.stringify(out));
});

after(() => {
  mkdirSync(join(here, '..', 'evidence'), { recursive: true });
  writeFileSync(join(here, '..', 'evidence', 'results-node.json'), JSON.stringify({
    date: new Date().toISOString(), node: process.version, points: results.reduce((s, r) => s + (r.points || 0), 0),
    pass: results.every(r => r.pass), results }, null, 1));
});
