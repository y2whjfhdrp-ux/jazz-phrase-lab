// C2：コード進行をローマ数字の列にする（設計§5.2、要件§8.1の「分類用コード進行の正規化キー」）。
// 基準キーの主音から長音階を基準に音名で数える・分数コードは分子・同じものが続いたら1つ・N.C.は数えない・テンションは4和音までの形にそろえる。
import { describe, expect, it } from 'vitest';
import { parseChord } from '../../../src/core/chord/parse';
import { romanOf, romanChord, romanDegree } from '../../../src/core/chord/roman';
import { newScore } from '../../../src/core/model/new-score';
import type { ChordEvent, KeyName, Score } from '../../../src/core/model/score';

const chord = (text: string, at = 0): ChordEvent => {
  const r = parseChord(text);
  if (!r.ok) throw new Error(text);
  return { id: `c${at}`, at, ...r.chord };
};
const key = (step: KeyName['tonic']['step'], alter = 0, mode: KeyName['mode'] = 'major'): KeyName => ({ tonic: { step, alter }, mode });
function score(chords: string[], referenceKey: KeyName | null = key('C'), fifths = 0): Score {
  const s = newScore('4/4', 4, fifths);
  return { ...s, referenceKey, chords: chords.map((t, i) => chord(t, i * 1920)) };
}

describe('ローマ数字の列（romanOf）', () => {
  it('II-V-I は基準キーが違っても同じ列になる', () => {
    expect(romanOf(score(['D-7', 'G7', 'C△7'])).text).toBe('II-7 V7 I△7');
    expect(romanOf(score(['F-7', 'B♭7', 'E♭△7'], key('E', -1))).text).toBe('II-7 V7 I△7');
    expect(romanOf(score(['G♯-7', 'C♯7', 'F♯△7'], key('F', 1))).text).toBe('II-7 V7 I△7');
  });

  it('音名で数える：C から E♭ は ♭III、G♭ は ♭V、F♯ は ♯IV、B♭ は ♭VII', () => {
    expect(romanOf(score(['E♭△7', 'G♭7', 'F♯ø7', 'B♭7'])).text).toBe('♭III△7 ♭V7 ♯IVø7 ♭VII7');
  });

  it('短調の基準キーも、主音から長音階を基準に数える（A短調の C は ♭III）', () => {
    expect(romanOf(score(['Bø7', 'E7', 'A-7', 'C△7'], key('A', 0, 'minor'))).text).toBe('IIø7 V7 I-7 ♭III△7');
  });

  it('分数コードは分子だけ・同じものが続いたら1つ・N.C.は数えない', () => {
    expect(romanOf(score(['C△7', 'C△7/E', 'N.C.', 'A-7', 'A-7'])).text).toBe('I△7 VI-7');
  });

  it('テンションは4和音までの形にそろえる（G7(♭9)・G13 は V7、D-9 は II-7、C△9 は I△7）', () => {
    expect(romanOf(score(['D-9', 'G7(♭9)', 'G13', 'C△9'])).text).toBe('II-7 V7 I△7');
  });

  it('時刻の順に並べる（入れた順ではない）', () => {
    const s = score([]);
    s.chords = [chord('G7', 1920), chord('D-7', 0), chord('C△7', 3840)];
    expect(romanOf(s).text).toBe('II-7 V7 I△7');
  });

  it('基準キーが未設定なら最初の調号の長調で数え、そのことを返す', () => {
    const r = romanOf(score(['G-7', 'C7', 'F△7'], null, -1));
    expect(r).toEqual({ text: 'II-7 V7 I△7', from: 'signature' });
    expect(romanOf(score(['D-7'])).from).toBe('reference');
  });

  it('コードがなければ空', () => {
    expect(romanOf(score([])).text).toBe('');
    expect(romanOf(score(['N.C.'])).text).toBe('');
  });
});

describe('1つずつの部品', () => {
  it('度数：異名同音も音名で区別する（C から D♭ は ♭II、C♯ は ♯I）', () => {
    const C = key('C').tonic;
    expect(romanDegree({ step: 'D', alter: -1 }, C)).toBe('♭II');
    expect(romanDegree({ step: 'C', alter: 1 }, C)).toBe('♯I');
    expect(romanDegree({ step: 'B', alter: 0 }, key('B', -1).tonic)).toBe('♯I');
    expect(romanDegree({ step: 'A', alter: -1 }, key('E').tonic)).toBe('♭IV');
  });
  it('種類：4和音までの形（3和音・6・sus・7sus4・ø7・°7・-△7 は残す）', () => {
    const C = key('C').tonic;
    const r = (t: string) => romanChord(chord(t), C);
    expect(['C', 'C-', 'C6', 'C-6', 'C+', 'C°', 'Csus4', 'C7sus4', 'Cø7', 'C°7', 'C-△7', 'C+7', 'C5'].map(r)).toEqual([
      'I',
      'I-',
      'I6',
      'I-6',
      'I+',
      'I°',
      'Isus4',
      'I7sus4',
      'Iø7',
      'I°7',
      'I-△7',
      'I+7',
      'I5',
    ]);
    expect(r('N.C.')).toBeNull();
  });
});
