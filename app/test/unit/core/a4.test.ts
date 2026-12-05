// A4 コードのテスト：文字の読み取り（FR-ED-11）、POC-04の譜例のコード表記との往復、置く・消す、挿入で動かないこと。
import { describe, expect, it } from 'vitest';
import { parseChord } from '../../../src/core/chord/parse';
import { apply } from '../../../src/core/edit/apply';
import type { Command } from '../../../src/core/edit/commands';
import { checkScore, parseScore } from '../../../src/core/model/check';
import type { Score } from '../../../src/core/model/score';
import { chordText } from '../../../src/render/chord-text';
import { FIXTURE_NAMES, P, emptyScore, loadFixture } from './fixtures';

/** 読んで、表示の文字に戻す */
const shown = (s: string) => {
  const r = parseChord(s);
  if (!r.ok) throw new Error(r.message);
  return chordText({ id: 'c', at: 0, ...r.chord });
};
const kind = (s: string) => {
  const r = parseChord(s);
  if (!r.ok) throw new Error(r.message);
  return r.chord.kind;
};

describe('A4 コードの文字の読み取り', () => {
  it.each([
    // 打った文字, 表示, 種類（MusicXMLのkind）
    ['D-7', 'D-7', 'minor-seventh'],
    ['Dm7', 'Dm7', 'minor-seventh'],
    ['C△7', 'C△7', 'major-seventh'],
    ['C△', 'C△', 'major-seventh'],
    ['Cmaj7', 'Cmaj7', 'major-seventh'],
    ['CM7', 'CM7', 'major-seventh'],
    ['C^7', 'C△7', 'major-seventh'],
    ['C△7/E', 'C△7/E', 'major-seventh'],
    ['G7', 'G7', 'dominant'],
    ['G7(♭9)', 'G7(♭9)', 'dominant'],
    ['G7(b9)', 'G7(♭9)', 'dominant'],
    ['G7b9', 'G7(♭9)', 'dominant'],
    ['G7(b9,#11)', 'G7(♭9,♯11)', 'dominant'],
    ['G7b9#9', 'G7(♭9,♯9)', 'dominant'],
    ['G13', 'G13', 'dominant-13th'],
    ['G7alt', '', ''],
    ['Bø7', 'Bø7', 'half-diminished'],
    ['Bø', 'Bø', 'half-diminished'],
    ['Bm7b5', 'Bm7♭5', 'half-diminished'],
    ['B-7b5', 'B-7♭5', 'half-diminished'],
    ['F#m7b5', 'F♯m7♭5', 'half-diminished'],
    ['C°7', 'C°7', 'diminished-seventh'],
    ['Co7', 'C°7', 'diminished-seventh'],
    ['Cdim7', 'Cdim7', 'diminished-seventh'],
    ['Cdim', 'Cdim', 'diminished'],
    ['C+', 'C+', 'augmented'],
    ['C+7', 'C+7', 'augmented-seventh'],
    ['Csus4', 'Csus4', 'suspended-fourth'],
    ['G7sus4', 'G7sus4', 'dominant'],
    ['C6', 'C6', 'major-sixth'],
    ['C69', 'C69', 'major-sixth'],
    ['C-6', 'C-6', 'minor-sixth'],
    ['C-△7', 'C-△7', 'major-minor'],
    ['CmMaj7', 'CmMaj7', 'major-minor'],
    ['Cm(maj7)', 'Cmmaj7', 'major-minor'],
    ['Cadd9', 'Cadd9', 'major'],
    ['C', 'C', 'major'],
    ['Cm', 'Cm', 'minor'],
    ['C-', 'C-', 'minor'],
    ['B♭7', 'B♭7', 'dominant'],
    ['Bb7', 'B♭7', 'dominant'],
    ['E♭/G', 'E♭/G', 'major'],
    ['Ebmaj7/Bb', 'E♭maj7/B♭', 'major-seventh'],
    ['N.C.', 'N.C.', 'none'],
    ['NC', 'N.C.', 'none'],
  ])('「%s」→ %s', (input, text, k) => {
    if (!text) {
      expect(parseChord(input).ok).toBe(false);
      return;
    }
    expect(shown(input)).toBe(text);
    expect(kind(input)).toBe(k);
  });

  it('iPadの全角文字や似た記号も読める', () => {
    expect(shown('Ｄ－７')).toBe('D-7');
    expect(shown('DΔ7')).toBe('D△7');
    expect(shown('Bm7♭5')).toBe('Bm7♭5');
    expect(shown(' G7 ( ♭9 ) ')).toBe('G7(♭9)');
  });

  it('読めない文字は理由を返す', () => {
    for (const s of ['', 'H7', '7', 'Cxyz', 'G7(♭10)', 'G7(b9', 'C/H']) {
      const r = parseChord(s);
      expect(r.ok, s).toBe(false);
      if (!r.ok) expect(r.message.length).toBeGreaterThan(0);
    }
  });

  it('分数コードのベースと根音の♭♯を正しく読む', () => {
    const r = parseChord('F#-7/C#');
    expect(r).toMatchObject({ ok: true, chord: { root: { step: 'F', alter: 1 }, bass: { step: 'C', alter: 1 } } });
  });

  it('7sus4 の構成音（4を足し3を抜く）は表示しない印つきで持つ', () => {
    const r = parseChord('G7sus4');
    expect(r.ok && r.chord.degrees?.every((d) => d.hidden)).toBe(true);
  });

  it('POC-04の譜例（MuseScoreから読んだコード）を表示どおりに打ち直すと、同じコードになる', () => {
    let count = 0;
    for (const name of FIXTURE_NAMES) {
      const parsed = parseScore(loadFixture(name));
      if (!parsed.ok) throw new Error(name);
      const score = parsed.score;
      for (const c of score.chords) {
        const text = chordText(c);
        const r = parseChord(text);
        expect(r.ok, text).toBe(true);
        if (!r.ok) continue;
        const back = { id: c.id, at: c.at, ...r.chord };
        expect(chordText(back), text).toBe(text);
        expect(back.kind, text).toBe(c.kind);
        expect(back.root).toEqual(c.root);
        expect(back.bass && { step: back.bass.step, alter: back.bass.alter }).toEqual(
          c.bass && { step: c.bass.step, alter: c.bass.alter },
        );
        const visible = (d: typeof back.degrees) => (d ?? []).filter((x) => !x.hidden).map((x) => [x.value, x.alter, x.type]);
        expect(visible(back.degrees), text).toEqual(visible(c.degrees));
        count++;
      }
    }
    expect(count).toBeGreaterThan(30);
  });
});

function run(s: Score, c: Command): Score {
  const r = apply(s, c);
  if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
  expect(checkScore(r.score)).toEqual([]);
  return r.score;
}
const chordAt = (s: string) => {
  const r = parseChord(s);
  if (!r.ok) throw new Error(r.message);
  return r.chord;
};
const list = (s: Score) => s.chords.map((c) => `${chordText(c)}@${c.at}`);

describe('A4 コードを置く・消す', () => {
  const base = () => emptyScore('4/4', 2);

  it('拍の頭にも拍の途中にも置ける（FR-ED-11）', () => {
    let s = run(base(), { type: 'chord.set', at: 0, chord: chordAt('D-7') });
    s = run(s, { type: 'chord.set', at: 1440, chord: chordAt('G7') }); // 2拍目の裏
    s = run(s, { type: 'chord.set', at: 3840 + 960 * 3 + 480, chord: chordAt('C△7') }); // 2小節4拍目の裏
    expect(list(s)).toEqual(['D-7@0', 'G7@1440', 'C△7@7200']);
  });

  it('同じ位置にあれば置き換える（idはそのまま）、置いたコードを選ぶ', () => {
    const s1 = run(base(), { type: 'chord.set', at: 960, chord: chordAt('D-7') });
    const id = s1.chords[0]!.id;
    const r = apply(s1, { type: 'chord.set', at: 960, chord: chordAt('Dm7b5') });
    expect(r.ok && list(r.score)).toEqual(['Dm7♭5@960']);
    expect(r.ok && r.score.chords[0]!.id).toBe(id);
    expect(r.ok && r.selection).toEqual({ kind: 'items', ids: [id] });
  });

  it('楽譜の終わりから先には置けない', () => {
    const s = base();
    expect(apply(s, { type: 'chord.set', at: 7680, chord: chordAt('C') })).toMatchObject({ ok: false, code: 'position' });
  });

  it('消す。ないコードは断る', () => {
    const s1 = run(base(), { type: 'chord.set', at: 960, chord: chordAt('D-7') });
    const r = apply(s1, { type: 'chord.delete', id: s1.chords[0]!.id });
    expect(r.ok && r.score.chords).toEqual([]);
    expect(r.ok && r.selection).toEqual({ kind: 'cursor', at: 960 });
    expect(apply(s1, { type: 'chord.delete', id: 'c99' })).toMatchObject({ ok: false, code: 'not-found' });
  });

  it('挿入モードで音を入れても、コードの位置は動かない（設計文書§8の5）', () => {
    let s = run(base(), { type: 'note.enter', at: 0, len: 960, pitch: P('C4'), mode: 'overwrite' });
    s = run(s, { type: 'note.enter', at: 960, len: 960, pitch: P('D4'), mode: 'overwrite' });
    s = run(s, { type: 'chord.set', at: 960, chord: chordAt('G7') });
    s = run(s, { type: 'note.enter', at: 0, len: 480, pitch: P('E4'), mode: 'insert' });
    expect(list(s)).toEqual(['G7@960']);
    // 消しても（詰めても）動かない
    s = run(s, { type: 'note.delete', ids: [s.events[0]!.id], mode: 'insert' });
    expect(list(s)).toEqual(['G7@960']);
  });
});
