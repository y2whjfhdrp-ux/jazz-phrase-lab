import { describe, expect, it } from 'vitest';
import { apply } from '../../../src/core/edit/apply';
import { newScore } from '../../../src/core/model/new-score';
import { pitchFromLetter } from '../../../src/input/pitch';
import { P } from '../core/fixtures';

const name = (p: { step: string; alter: number; octave: number }) => `${p.step}${['bb', 'b', '', '#', '##'][p.alter + 2]}${p.octave}`;

describe('音名キー → 音高（MuseScoreと同じ決め方）', () => {
  it('前に音がなければ、ト音記号はC4〜B4（ヘ音記号はC3〜B3）', () => {
    const s = newScore();
    expect(['C', 'G', 'B'].map((l) => name(pitchFromLetter(s, 0, l as 'C')))).toEqual(['C4', 'G4', 'B4']);
    expect(name(pitchFromLetter({ ...s, clef: 'bass' }, 0, 'A'))).toBe('A3');
  });
  it('直前の音にいちばん近いオクターブ', () => {
    const r = apply(newScore(), { type: 'note.enter', at: 0, len: 960, pitch: P('A4'), mode: 'overwrite' });
    if (!r.ok) throw new Error();
    expect(name(pitchFromLetter(r.score, 960, 'C'))).toBe('C5');
    expect(name(pitchFromLetter(r.score, 960, 'E'))).toBe('E4');
    expect(name(pitchFromLetter(r.score, 960, 'D'))).toBe('D5');
  });
  it('調号の♯♭が付く（ト長調のF→F♯、変ロ長調のB・E→♭）', () => {
    expect(name(pitchFromLetter(newScore('4/4', 1, 1), 0, 'F'))).toBe('F#4');
    expect(name(pitchFromLetter(newScore('4/4', 1, -2), 0, 'B'))).toBe('Bb4');
    expect(name(pitchFromLetter(newScore('4/4', 1, -2), 0, 'E'))).toBe('Eb4');
  });
});

describe('綴り（Jキー・画面鍵盤の道具）', () => {
  it('同じ高さの書き方を全部出す（B♯3＝C4＝D𝄫4）', async () => {
    const { spellings, semitone } = await import('../../../src/input/pitch');
    expect(spellings(P('C4')).map(name)).toEqual(['B#3', 'C4', 'Dbb4']);
    expect(semitone(P('C4'))).toBe(60);
    expect(semitone(P('B#3'))).toBe(60);
  });
  it('Jを押すたびに臨時記号の少ない順に替わり、一周する', async () => {
    const { nextSpelling } = await import('../../../src/input/pitch');
    const seen = [P('C4')];
    for (let i = 0; i < 3; i++) seen.push(nextSpelling(seen.at(-1)!));
    expect(seen.map(name)).toEqual(['C4', 'B#3', 'Dbb4', 'C4']);
  });
});
