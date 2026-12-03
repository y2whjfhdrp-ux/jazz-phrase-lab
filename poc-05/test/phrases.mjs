// Hand-written test phrases P01–P07 (spec §5.1) in the POC-04 internal format plus baseKey / analysisKeys.
// Token: PITCH:DUR, e.g. "D4:8", "C#5:4.", "r:2", a trailing "~" starts a tie, a leading "[F##4]" adds a grace note.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const T = require('../transpose.js');

const TPQ = 960;
const DUR = { 1: 4 * TPQ, 2: 2 * TPQ, 4: TPQ, 8: TPQ / 2, 16: TPQ / 4 };
const TYPE = { 1: 'whole', 2: 'half', 4: 'quarter', 8: 'eighth', 16: '16th' };

function key(spec) { // "E" | "C#m" -> {step, alter, mode}
  const minor = spec.endsWith('m');
  return { ...T.parse(minor ? spec.slice(0, -1) : spec), mode: minor ? 'minor' : 'major' };
}

export function phrase({ title, base, keys = { 0: base }, analysis, bars, chords = [] }) {
  const bar = 4 * TPQ;
  const s = { title, partName: 'Trombone', baseKey: key(base), measures: [], events: [], chords: [], slurs: [] };
  let id = 0, pendingTie = false;
  bars.forEach((b, i) => {
    const m = { number: String(i + 1), implicit: false, at: i * bar, len: bar, time: null, key: null, clef: null, barRight: null };
    if (i === 0) { m.time = { beats: 4, beatType: 4, symbol: null }; m.clef = { sign: 'F', line: '4', octave: null }; }
    if (keys[i]) { const k = key(keys[i]); m.key = { fifths: T.keyFifths(k), mode: k.mode }; }
    s.measures.push(m);
    let at = i * bar;
    for (let tok of b.trim().split(/\s+/)) {
      const graces = [];
      let g;
      while ((g = /^\[([^\]]+)\]/.exec(tok))) { graces.push({ id: 'g' + (++id), pitch: pitchOf(g[1]), type: 'eighth', slash: true }); tok = tok.slice(g[0].length); }
      const tieStart = tok.endsWith('~'); if (tieStart) tok = tok.slice(0, -1);
      const [p, d] = tok.split(':');
      const dotted = d.endsWith('.');
      const n = Number(dotted ? d.slice(0, -1) : d);
      const len = DUR[n] * (dotted ? 1.5 : 1);
      const ev = { id: 'n' + (++id), at, len, type: TYPE[n] };
      if (dotted) ev.dots = 1;
      if (p === 'r') ev.rest = true; else ev.pitch = pitchOf(p);
      if (tieStart || pendingTie) ev.tie = { start: tieStart, stop: pendingTie };
      pendingTie = tieStart;
      if (graces.length) ev.graces = graces;
      s.events.push(ev);
      at += len;
    }
    if (at !== (i + 1) * bar) throw new Error(`${title}: bar ${i + 1} has wrong length`);
  });
  for (const [b, beat, root, kind, bass, degrees] of chords) {
    const c = { at: b * bar + beat * TPQ, root: T.parse(root), kind };
    if (bass) c.bass = T.parse(bass);
    if (degrees) c.degrees = degrees;
    s.chords.push(c);
  }
  s.analysisKeys = (analysis || [[0, 0, base]]).map(([b, beat, k]) => ({ at: b * bar + beat * TPQ, ...key(k) }));
  return T.respellAccidentals(s); // displayed accidentals from the key, like a notation program
}
function pitchOf(s) { const p = T.parse(s); if (p.octave === undefined) throw new Error('octave missing: ' + s); return p; }

export const P01 = phrase({
  title: 'P01 II–V–I in C', base: 'C',
  bars: ['D4:8 F4:8 A4:8 C5:8 B4:8 Bb4:8 A4:8 G4:8', 'G4:8 Ab4:8 G4:8 F4:8 E4:8 D4:8 D#4:8 E4:8', 'C5:4 B4:8 G4:8 F#4:8 G4:8 E4:4'],
  chords: [[0, 0, 'D', 'minor-seventh'], [1, 0, 'G', 'dominant'], [2, 0, 'C', 'major-seventh']]
});

export const P02 = phrase({
  title: 'P02 minor II–V–I in C minor', base: 'Cm',
  bars: ['D4:8 F4:8 Ab4:8 C5:8 B4:8 Ab4:8 F4:8 D4:8', 'B3:8 D4:8 F4:8 Ab4:8 G4:4 F4:8 Eb4:8', 'C4:4 Eb4:4 G4:4 A4:4'],
  chords: [[0, 0, 'D', 'half-diminished'], [1, 0, 'G', 'dominant', null, [{ value: 9, alter: -1, type: 'add' }]], [2, 0, 'C', 'minor-sixth']]
});

export const P03 = phrase({
  title: 'P03 independent keys', base: 'F', keys: { 0: 'C' }, analysis: [[0, 0, 'Bb']],
  bars: ['C4:8 Eb4:8 G4:8 Bb4:8 A4:8 G4:8 F4:8 Eb4:8', 'F4:8 A4:8 C5:8 Eb5:8 D5:2'],
  chords: [[0, 0, 'C', 'minor-seventh'], [1, 0, 'F', 'dominant']]
});

export const P04 = phrase({
  title: 'P04 key changes', base: 'C', keys: { 0: 'C', 2: 'E', 4: 'Ab' },
  analysis: [[0, 0, 'C'], [2, 0, 'E'], [3, 0, 'C#m'], [4, 0, 'Ab']],
  bars: ['C4:4 E4:4 G4:4 B4:4', 'D5:4 C5:4 B4:4 G#4:4~', 'G#4:2 B4:4 D#5:4', 'E5:2 C#5:4 B4:4~', 'B4:4 C5:4 Eb5:4 Ab4:4', 'Ab4:1'],
  chords: [[0, 0, 'C', 'major-seventh'], [1, 0, 'B', 'dominant'], [2, 0, 'E', 'major-seventh'], [3, 0, 'C#', 'minor-seventh'], [4, 0, 'Eb', 'dominant'], [5, 0, 'Ab', 'major-seventh']]
});

export const P05 = phrase({
  title: 'P05 slash chords, graces, double sharps', base: 'G#m',
  bars: ['[F##4]G#4:4 B4:4 D#5:4 F##4:4', 'G#4:2 A#4:4 B4:4', 'D#5:4 C##5:4 D#5:2'],
  chords: [[0, 0, 'G#', 'minor-seventh'], [1, 0, 'E', 'major', 'G#'], [1, 2, 'F#', 'half-diminished'],
    [2, 0, 'D#', 'dominant', null, [{ value: 11, alter: 1, type: 'add' }]], [2, 2, 'B', 'major', 'D#']]
});

export const P07 = phrase({
  title: 'P07 wide range', base: 'C',
  bars: ['G2:4 C3:4 E3:4 G3:4', 'C4:4 E4:4 G4:4 C5:4', 'E5:2 G5:2']
});

export const ALL = { P01, P02, P03, P04, P05, P07 };
