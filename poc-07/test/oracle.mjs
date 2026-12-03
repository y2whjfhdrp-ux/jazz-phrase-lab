// Answers built only from Tonal 6.4.2 (test-only "second calculator", spec §1). Not used by the app.
import { Interval, Chord, Progression } from 'tonal';

const accOf = alt => alt === 0 ? '' : alt === 2 ? '𝄪' : alt === -2 ? '𝄫' : (alt > 0 ? '♯' : '♭').repeat(Math.abs(alt));
const nm = n => n.step + (n.alter > 0 ? '#'.repeat(n.alter) : 'b'.repeat(-n.alter));

// Degree label of `note` above `ref` (pitch classes {step, alter}), octave removed.
export function degree(ref, note) {
  const i = Interval.get(Interval.distance(nm(ref), nm(note)));
  if (i.empty) throw new Error(`tonal: no interval ${nm(ref)}→${nm(note)}`);
  // Tonal answers some triple-augmented/diminished intervals as descending (e.g. C♭→A𝄪 gives "-1"):
  // those spellings never occur in practice, so the caller skips them (counted in the results)
  if (i.dir < 0 || Math.abs(i.alt) > 2) return null;
  return accOf(i.alt) + (((i.num - 1) % 7) + 1);
}

// MusicXML kind -> Tonal chord symbol. 11th/13th kinds take the chord tones of their 7th chord (spec §3.2),
// so the symbol only has to give the right tones up to the 7th.
export const KIND_SYMBOL = {
  'major': 'M', 'minor': 'm', 'augmented': 'aug', 'diminished': 'dim', 'dominant': '7', 'major-seventh': 'maj7',
  'minor-seventh': 'm7', 'diminished-seventh': 'dim7', 'augmented-seventh': '7#5', 'half-diminished': 'm7b5',
  'major-minor': 'mMaj7', 'major-sixth': '6', 'minor-sixth': 'm6', 'suspended-fourth': 'sus4', 'suspended-second': 'sus2',
  'power': '5', 'dominant-ninth': '9', 'major-ninth': 'maj9', 'minor-ninth': 'm9', 'dominant-11th': '9', 'major-11th': 'maj9',
  'minor-11th': 'm11', 'dominant-13th': '13', 'major-13th': 'maj13', 'minor-13th': 'm13'
};
export function chordTones(kind) {
  const c = Chord.get('C' + KIND_SYMBOL[kind]);
  if (c.empty) throw new Error('tonal: unknown chord ' + kind);
  return new Set(c.intervals.map(x => Interval.get(x)).filter(i => i.num <= 7).map(i => accOf(i.alt) + i.num));
}
const TENSION_NUM = { 2: 9, 4: 11, 6: 13 };
export function chordDegree(root, kind, note) {
  const simple = degree(root, note);
  const tones = chordTones(kind);
  const m = /^(♭|♯)?([246])$/.exec(simple);
  const ok = m && !(m[2] === '4' && m[1] === '♭') && !(m[2] === '6' && m[1] === '♯') && !tones.has(simple); // ♭4, ♯6 are not tensions
  return { simple, tension: ok ? (m[1] || '') + TENSION_NUM[m[2]] : simple };
}

// Numeral part of Tonal's Roman numeral (♭/♯ + I..VII)
export function numeral(tonic, root) {
  const r = Progression.toRomanNumerals(nm(tonic), [nm(root) + 'maj7'])[0];
  const m = /^((?:b|#)*)(VII|VI|V|IV|III|II|I)/.exec(r);
  if (!m) throw new Error('tonal: no numeral for ' + r);
  const a = m[1].length * (m[1].startsWith('#') ? 1 : -1);
  return accOf(a) + m[2];
}
