// Independent answer key built only from Tonal 6.4.2 (spec §1: Tonal is used for checking, never in the app).
// It follows the rules of spec §3 written with Tonal's own operations, so a spelling bug in transpose.js shows up
// as a disagreement.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { Note, Interval, Key } = require('tonal');

const nm = p => p.step + (p.alter > 0 ? '#'.repeat(p.alter) : 'b'.repeat(-p.alter)) + (p.octave ?? '');
const back = s => { const n = Note.get(s); return n.oct === undefined || Number.isNaN(n.oct) ? { step: n.letter, alter: n.alt } : { step: n.letter, alter: n.alt, octave: n.oct }; };
const keyAlteration = (tonic, mode) => (mode === 'minor' ? Key.minorKey(tonic).alteration : Key.majorKey(tonic).alteration);
const sectionTonic = (fifths, mode) => Note.transposeFifths(mode === 'minor' ? 'A' : 'C', fifths);

// The key interval: from the base key to the named target, the direction with semitones in [-6, 5].
export function keyInterval(base, target) {
  for (const o of [3, 4, 5]) {
    const iv = Interval.distance(nm(base) + 4, target + o);
    const st = Interval.get(iv).semitones;
    if (st >= -6 && st <= 5) return iv;
  }
  throw new Error('no interval');
}

export function expected(score, target) {
  const iv = keyInterval(score.baseKey, target);
  const secs = [];
  for (const m of score.measures) if (m.key) secs.push({ at: m.at, tonic: sectionTonic(m.key.fifths, m.key.mode), mode: m.key.mode });
  for (const s of secs) {
    const t = Note.transpose(s.tonic, iv);
    const a = keyAlteration(t, s.mode);
    s.fix = a > 7 ? '2d' : a < -7 ? '-2d' : null;
    s.result = s.fix ? Note.transpose(t, s.fix) : t;
    s.fifths = keyAlteration(s.result, s.mode);
  }
  const sec = at => { let c = secs[0]; for (const s of secs) if (s.at <= at) c = s; return c; };
  const one = (src, at) => {
    let r = Note.transpose(nm(src), iv);
    const s = sec(at); if (s.fix) r = Note.transpose(r, s.fix);
    const alt = Note.get(r).alt;
    if (Math.abs(alt) >= 2 && Math.abs(alt) > Math.abs(src.alter)) r = Note.simplify(r);
    return back(r);
  };
  const notes = [];
  let prev = null;
  for (const e of score.events) {
    for (const g of e.graces || []) if (g.pitch) notes.push({ id: g.id, ...one(g.pitch, e.at) });
    if (!e.pitch) continue;
    let r;
    if (e.tie?.stop && prev && prev.src.tie?.start && Note.midi(nm(prev.src.pitch)) === Note.midi(nm(e.pitch))) r = { ...prev.res };
    else r = one(e.pitch, e.at);
    notes.push({ id: e.id, ...r });
    prev = { src: e, res: r };
  }
  const chords = score.chords.map(c => ({ root: one(c.root, c.at), bass: c.bass ? one({ step: c.bass.step, alter: c.bass.alter }, c.at) : null }));
  const analysis = (score.analysisKeys || []).map(a => {
    let t = Note.transpose(nm(a), iv);
    const s = sec(a.at); if (s.fix) t = Note.transpose(t, s.fix);
    return { ...back(t), mode: a.mode };
  });
  return { interval: iv, semitones: Interval.get(iv).semitones, keys: secs.map(s => s.fifths), notes, chords, analysis, base: back(target) };
}
