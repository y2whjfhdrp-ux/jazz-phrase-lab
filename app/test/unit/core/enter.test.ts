// note.enter の最小版（S2：上書きだけ）。A1で挿入・小節の自動追加などを足す。
import { describe, expect, it } from 'vitest';
import { apply } from '../../../src/core/edit/apply';
import { toSounding } from '../../../src/core/edit/renotate';
import type { Pitch, Score } from '../../../src/core/model/score';
import { P, emptyScore } from './fixtures';

function enter(s: Score, at: number, len: number, pitch: Pitch | null) {
  const r = apply(s, { type: 'note.enter', at, len, pitch, mode: 'overwrite' });
  if (!r.ok) throw new Error(r.message);
  return r;
}
/** 鳴る音の列を「C4 960」のような短い文字にする（休符は r） */
const show = (s: Score) =>
  toSounding(s.events).map((n) => `${n.pitch ? n.pitch.step + (n.pitch.alter ? (n.pitch.alter > 0 ? '#' : 'b') : '') + n.pitch.octave : 'r'} ${n.len}`);

describe('1音を入れる（上書き）', () => {
  it('空の小節の頭に4分のC4：残りは休符、カーソルは次の拍', () => {
    const r = enter(emptyScore('4/4', 2), 0, 960, P('C4'));
    expect(show(r.score)).toEqual(['C4 960', 'r 2880', 'r 3840']);
    expect(r.selection).toEqual({ kind: 'cursor', at: 960 });
    // 記譜は分け直しの規則（S1）どおり：4分・付点2分休符・全休符
    expect(r.score.events.map((e) => (e.measureRest ? 'whole-rest' : `${e.type}${e.dots ? '.' : ''}`))).toEqual([
      'quarter', 'half.', 'whole-rest',
    ]);
  });
  it('C・D・Eと続けて入れる', () => {
    let s = emptyScore('4/4', 2);
    let at = 0;
    for (const p of ['C4', 'D4', 'E4']) {
      const r = enter(s, at, 960, P(p));
      s = r.score;
      at = (r.selection as { at: number }).at;
    }
    expect(show(s)).toEqual(['C4 960', 'D4 960', 'E4 960', 'r 960', 'r 3840']);
    expect(at).toBe(2880);
  });
  it('小節線をまたぐ2分音符はタイで分かれる（FR-ED-07）', () => {
    const r = enter(emptyScore('4/4', 2), 2880, 1920, P('G4'));
    const g = r.score.events.filter((e) => e.pitch);
    expect(g.map((e) => [e.at, e.len, e.tie])).toEqual([
      [2880, 960, { start: true, stop: false }],
      [3840, 960, { start: false, stop: true }],
    ]);
    expect(show(r.score)).toEqual(['r 2880', 'G4 1920', 'r 2880']);
  });
  it('長い音の途中に上書きすると、前は短くなり、はみ出した後ろは休符', () => {
    let s = enter(emptyScore('4/4', 1), 0, 3840, P('C4')).score;
    s = enter(s, 960, 480, P('D4')).score;
    expect(show(s)).toEqual(['C4 960', 'D4 480', 'r 480', 'r 1920']);
  });
  it('休符も入れられる。小節が全部休みになれば全休符に戻る', () => {
    let s = enter(emptyScore('4/4', 1), 0, 960, P('C4')).score;
    s = enter(s, 0, 480, null).score;
    expect(show(s)).toEqual(['r 3840']);
    expect(s.events[0]?.measureRest).toBe(true);
  });
  it('楽譜の終わりで切る。終わりより後ろは断る', () => {
    const r = enter(emptyScore('4/4', 1), 2880, 1920, P('C5'));
    expect(show(r.score)).toEqual(['r 2880', 'C5 960']);
    expect(r.selection).toEqual({ kind: 'cursor', at: 3840 });
    expect(apply(r.score, { type: 'note.enter', at: 3840, len: 960, pitch: P('C4'), mode: 'overwrite' })).toMatchObject({
      ok: false, code: 'out-of-range',
    });
  });
  it('挿入モードはまだ断る（A1）', () => {
    expect(apply(emptyScore(), { type: 'note.enter', at: 0, len: 960, pitch: P('C4'), mode: 'insert' })).toMatchObject({
      ok: false, code: 'not-implemented',
    });
  });
  it('触っていない小節は元の書き方のまま（id も同じ）', () => {
    const s = emptyScore('4/4', 3);
    const r = enter(s, 0, 960, P('C4'));
    expect(r.score.events.filter((e) => e.at >= 3840)).toEqual(s.events.filter((e) => e.at >= 3840));
  });
});
