// Hand-written analysis cases A01–A08 (spec §5.1) with their expected values.
// Each note is written "chord-simple/chord-tension/key" in score order (grace notes before their main note), "-" = no value.
// Built with POC-05's phrase() helper (PITCH:DUR tokens, "~" starts a tie, "[Bb4]" adds a grace note).
import { phrase, P04 } from '../../poc-05/test/phrases.mjs';

const alt = (value, alter, type = 'add') => ({ value, alter, type });

export const CASES = [
  {
    id: 'A01', title: '要件§6.3の例（キーC、G7）',
    score: phrase({ title: 'A01', base: 'C', bars: ['B4:4 D5:4 F5:4 Ab4:4'], chords: [[0, 0, 'G', 'dominant']] }),
    notes: ['3/3/7', '5/5/2', '♭7/♭7/4', '♭2/♭9/♭6'],
    chords: ['V7']
  },
  {
    id: 'A02', title: '異名同音（C7上のD♯とE♭など）',
    score: phrase({ title: 'A02', base: 'C', bars: ['D#4:4 Eb4:4 F#4:4 Gb4:4', 'G#4:4 Ab4:4 D4:4 A4:4'], chords: [[0, 0, 'C', 'dominant']] }),
    notes: ['♯2/♯9/♯2', '♭3/♭3/♭3', '♯4/♯11/♯4', '♭5/♭5/♭5', '♯5/♯5/♯5', '♭6/♭13/♭6', '2/9/2', '6/13/6'],
    chords: ['I7']
  },
  {
    id: 'A03', title: 'コード構成音の例外',
    score: phrase({
      title: 'A03', base: 'C', bars: ['A4:4 A4:4 F4:4 A4:4', 'Gb4:4 Bbb4:4 A4:4 F#4:4', 'D4:4 A4:4 D4:4 F4:4'],
      chords: [[0, 0, 'C', 'major-sixth'], [0, 1, 'C', 'minor-sixth'], [0, 2, 'C', 'suspended-fourth'], [0, 3, 'C', 'major-seventh'],
        [1, 0, 'C', 'half-diminished'], [1, 1, 'C', 'diminished-seventh'], [1, 2, 'C', 'diminished-seventh'], [1, 3, 'C', 'dominant', null, [alt(5, -1, 'alter')]],
        [2, 0, 'C', 'suspended-second'], [2, 1, 'C', 'major', null, [alt(6, 0)]], [2, 2, 'C', 'major-seventh', null, [alt(9, 0)]], [2, 3, 'C', 'minor-seventh']]
    }),
    notes: ['6/6/6', '6/6/6', '4/4/4', '6/13/6', '♭5/♭5/♭5', '𝄫7/𝄫7/𝄫7', '6/13/6', '♯4/♯11/♯4', '2/2/2', '6/6/6', '2/9/2', '4/11/4'],
    chords: ['I6', 'Im6', 'Isus4', 'I△7', 'Iø7', 'Idim7', 'Idim7', 'I7(♭5)', 'Isus2', 'I(6)', 'I△7(9)', 'Im7']
  },
  {
    id: 'A04', title: 'Cマイナーの II–V–I',
    score: phrase({
      title: 'A04', base: 'Cm', bars: ['D4:4 F4:4 Ab4:4 C5:4', 'B4:4 Ab4:4 Bb4:4 Eb4:4', 'Eb4:4 A4:4 G4:4 C4:4'],
      chords: [[0, 0, 'D', 'half-diminished'], [1, 0, 'G', 'dominant', null, [alt(9, -1)]], [2, 0, 'C', 'minor-sixth']]
    }),
    notes: ['1/1/2', '♭3/♭3/4', '♭5/♭5/♭6', '♭7/♭7/1', '3/3/7', '♭2/♭9/♭6', '♭3/♭3/♭7', '♭6/♭13/♭3', '♭3/♭3/♭3', '6/6/6', '5/5/5', '1/1/1'],
    chords: ['IIø7', 'V7(♭9)', 'Im6']
  },
  {
    id: 'A05', title: 'タイの途中のコード・調性の変更、コードより前、N.C.、前打音',
    score: phrase({
      title: 'A05', base: 'C', analysis: [[0, 0, 'C'], [1, 0, 'F']],
      bars: ['E4:4 F4:2 G4:4~', 'G4:2 A4:4 [Bb4]C5:4', 'D5:2 r:2'],
      chords: [[0, 1, 'D', 'minor-seventh'], [0, 3, 'G', 'dominant'], [1, 0, 'C', 'major-seventh'], [1, 3, 'F', 'major-seventh'], [2, 0, 'C', 'none']]
    }),
    notes: ['-/-/3', '♭3/♭3/4', '1/1/5', '1/1/5', '6/13/3', '4/11/4', '5/5/5', '-/-/6'],
    chords: ['IIm7', 'V7', 'V△7', 'I△7', null]
  },
  {
    id: 'A06', title: '半音のディグリー・分数コード・テンション付き',
    score: phrase({
      title: 'A06', base: 'C', bars: ['F4:4 G4:4 C5:4 Ab4:4', 'A4:2 Db5:4 F#4:4'],
      chords: [[0, 0, 'Db', 'dominant'], [0, 1, 'Ab', 'major-seventh'], [0, 2, 'F#', 'half-diminished'], [0, 3, 'Bb', 'dominant'],
        [1, 0, 'F', 'major', 'G'], [1, 2, 'C', 'dominant', null, [alt(9, -1), alt(11, 1)]]]
    }),
    notes: ['3/3/4', '7/7/5', '♭5/♭5/1', '♭7/♭7/♭6', '3/3/6', '♭2/♭9/♭2', '♯4/♯11/♯4'],
    chords: ['♭II7', '♭VI△7', '♯IVø7', '♭VII7', 'IV/V', 'I7(♭9,♯11)']
  },
  {
    id: 'A07', title: '途中で分析用調性が変わる（POC-05のP04）',
    score: P04,
    notes: ['1/1/1', '3/3/3', '5/5/5', '7/7/7', '♭3/♭3/2', '♭2/♭9/1', '1/1/7', '6/13/♯5', '6/13/♯5', '5/5/5', '7/7/7',
      '♭3/♭3/♭3', '1/1/1', '♭7/♭7/♭7', '♭7/♭7/♭7', '6/13/3', '1/1/5', '4/11/1', '1/1/1'],
    chords: ['I△7', 'VII7', 'I△7', 'Im7', 'V7', 'I△7']
  },
  {
    id: 'A08', title: '分析用調性がF♭メジャー（調号8個以上でも綴りのまま）',
    // the spelling POC-05 gives when P03 (analysis key B♭) is transposed to C♭ without double-flat simplification
    score: phrase({
      title: 'A08', base: 'Cb', analysis: [[0, 0, 'Fb']], bars: ['Gb4:4 Bbb4:4 Db5:4 Fb5:4', 'Cb5:4 Eb5:4 Gb5:4 Ab4:4'],
      chords: [[0, 0, 'Gb', 'minor-seventh'], [1, 0, 'Cb', 'dominant']]
    }),
    notes: ['1/1/2', '♭3/♭3/4', '5/5/6', '♭7/♭7/1', '1/1/5', '3/3/7', '5/5/2', '6/13/3'],
    chords: ['IIm7', 'V7'],
    keyLabels: ['F♭（＝E）']
  }
];

export function fmt(n) { return `${n.chordSimple ?? '-'}/${n.chordTension ?? '-'}/${n.keyDegree ?? '-'}`; }
