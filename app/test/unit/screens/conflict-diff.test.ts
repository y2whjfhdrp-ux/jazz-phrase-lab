// G2：見比べの画面の「違う小節」「名前・メタデータの違い」
import { describe, expect, it } from 'vitest';
import { apply } from '../../../src/core/edit/apply';
import { differentFields, differentMeasures } from '../../../src/screens/conflict/diff';
import { emptyMeta } from '../../../src/storage/types';
import { P, emptyScore } from '../core/fixtures';
import type { Score } from '../../../src/core/model/score';

const enter = (s: Score, at: number, pitch: string): Score => {
  const r = apply(s, { type: 'note.enter', at, len: 960, pitch: P(pitch), mode: 'overwrite' });
  if (!r.ok) throw new Error(r.message);
  return r.score;
};

describe('見比べの違い（screens/conflict/diff）', () => {
  it('同じ楽譜なら違いなし。音のidが違うだけなら同じとみなす', () => {
    const a = enter(emptyScore(), 0, 'C4');
    const b = enter(emptyScore(), 0, 'C4');
    expect(differentMeasures(a, a)).toEqual([]);
    expect(differentMeasures(a, b)).toEqual([]);
  });

  it('音が違う小節だけを番号で返す（1から数える）', () => {
    const base = enter(emptyScore(), 0, 'C4');
    const a = enter(base, 3840 * 2, 'E4');
    const b = enter(base, 3840 * 2, 'F4');
    expect(differentMeasures(a, b)).toEqual(['3']);
    expect(differentMeasures(base, enter(base, 3840 * 3 + 960, 'G4'))).toEqual(['4']);
  });

  it('小節の数が違えば、片方にしかない小節も違う。弱起は「弱起」と呼び、1小節目から数える', () => {
    expect(differentMeasures(emptyScore('4/4', 4), emptyScore('4/4', 6))).toEqual(['5', '6']);
    const p = emptyScore('4/4', 4, 960);
    expect(differentMeasures(p, enter(p, 0, 'G4'))).toEqual(['弱起']);
    expect(differentMeasures(p, enter(p, 960, 'G4'))).toEqual(['1']);
  });

  it('名前・メタデータ・ゴミ箱の違いを並べる（同じ項目は出さない）', () => {
    const m = emptyMeta();
    const a = { title: 'A', meta: { ...m, performer: 'Parker', tags: ['ii-V'] }, deleted: false };
    const b = { title: 'B', meta: { ...m, performer: 'Parker', tags: ['ii-V', 'bebop'] }, deleted: true };
    expect(differentFields(a, b)).toEqual([
      { label: '名前', a: 'A', b: 'B' },
      { label: 'タグ', a: 'ii-V', b: 'ii-V、bebop' },
      { label: 'ゴミ箱', a: '入れていない', b: '入れた' },
    ]);
    expect(differentFields(a, a)).toEqual([]);
  });
});
