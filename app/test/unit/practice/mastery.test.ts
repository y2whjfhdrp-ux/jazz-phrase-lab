// Phase 5 M1：習熟度の計算（設計§4.1）。画面を持たない部品 practice/mastery.ts を確かめる。
import { describe, expect, it } from 'vitest';
import type { Score } from '../../../src/core/model/score';
import {
  MASTERY_ORDER,
  cycleLevel,
  levelOf,
  masteryCounts,
  masteryLabels,
  matchesMastery,
  melodyChanged,
  resetMastery,
  withLevel,
} from '../../../src/practice/mastery';
import { Meta, emptyMeta } from '../../../src/storage/types';
import { emptyScore, P } from '../core/fixtures';

/** C長調4/4、1小節目に C4 E4 G4 C5（四分音符） */
function melody(): Score {
  const s = emptyScore('4/4', 2);
  s.events = [
    { id: 'a', at: 0, len: 480, pitch: P('C4') },
    { id: 'b', at: 480, len: 480, pitch: P('E4') },
    { id: 'c', at: 960, len: 480, pitch: P('G4') },
    { id: 'd', at: 1440, len: 480, pitch: P('C5') },
    { id: 'r', at: 1920, len: 1920, rest: true, measureRest: true },
  ];
  return s;
}

describe('ボタンの並び（判断点1：4度圏で固定）', () => {
  it('C F B♭ E♭ A♭ D♭ G♭ B E A D G の12キー', () => {
    expect(MASTERY_ORDER).toEqual([0, 5, 10, 3, 8, 1, 6, 11, 4, 9, 2, 7]);
    expect(new Set(MASTERY_ORDER).size).toBe(12);
  });
  it('名前はフレーズの長短に合わせる（長調は♭寄り、F♯ではなくG♭。短調は m を付ける）', () => {
    const major = masteryLabels('major');
    expect(MASTERY_ORDER.map((pc) => major[pc])).toEqual(['C', 'F', 'B♭', 'E♭', 'A♭', 'D♭', 'G♭', 'B', 'E', 'A', 'D', 'G']);
    const minor = masteryLabels('minor');
    expect(minor[0]).toBe('Cm');
    expect(minor[9]).toBe('Am');
  });
});

describe('1タップの変化と保存の形', () => {
  it('書いていないキーは未習得。未習得→練習中→習得済み→未習得', () => {
    expect(levelOf(undefined, 3)).toBe('none');
    expect(cycleLevel('none')).toBe('learning');
    expect(cycleLevel('learning')).toBe('mastered');
    expect(cycleLevel('mastered')).toBe('none');
  });
  it('withLevel は新しい Meta を返し、元は変えない。未習得はキーを消し、空なら mastery ごと消す', () => {
    const m0 = emptyMeta();
    const m1 = withLevel(m0, 7, 'learning');
    expect(m0.mastery).toBeUndefined();
    expect(m1.mastery).toEqual({ '7': 'learning' });
    const m2 = withLevel(m1, 0, 'mastered');
    expect(m2.mastery).toEqual({ '7': 'learning', '0': 'mastered' });
    const m3 = withLevel(withLevel(m2, 7, 'none'), 0, 'none');
    expect('mastery' in m3).toBe(false);
    // 保存の検査（Meta）を通る
    for (const m of [m1, m2, m3]) expect(Meta.safeParse(m).success).toBe(true);
  });
  it('ピッチクラスは0〜11に丸める（-2は10、14は2）', () => {
    expect(withLevel(emptyMeta(), -2, 'learning').mastery).toEqual({ '10': 'learning' });
    expect(withLevel(emptyMeta(), 14, 'learning').mastery).toEqual({ '2': 'learning' });
  });
  it('数える：習得済み・練習中', () => {
    expect(masteryCounts(undefined)).toEqual({ mastered: 0, learning: 0 });
    expect(masteryCounts({ '0': 'mastered', '5': 'mastered', '7': 'learning' })).toEqual({ mastered: 2, learning: 1 });
  });
  it('resetMastery は習熟度だけを消す（他のメタデータは残す）', () => {
    const m = { ...emptyMeta(), performer: 'Parker', mastery: { '0': 'mastered' as const } };
    const r = resetMastery(m);
    expect('mastery' in r).toBe(false);
    expect(r.performer).toBe('Parker');
  });
});

describe('一覧の絞り込み（まだない・練習中がある・全部習得済み）', () => {
  const all = Object.fromEntries(MASTERY_ORDER.map((pc) => [String(pc), 'mastered' as const]));
  it('まだない：1つも付いていない', () => {
    expect(matchesMastery(undefined, 'none')).toBe(true);
    expect(matchesMastery({ '0': 'learning' }, 'none')).toBe(false);
  });
  it('練習中がある', () => {
    expect(matchesMastery({ '0': 'learning', '5': 'mastered' }, 'learning')).toBe(true);
    expect(matchesMastery({ '5': 'mastered' }, 'learning')).toBe(false);
  });
  it('全部習得済み：12キーすべて', () => {
    expect(matchesMastery(all, 'complete')).toBe(true);
    expect(matchesMastery({ ...all, '7': 'learning' }, 'complete')).toBe(false);
    expect(matchesMastery({ '0': 'mastered' }, 'complete')).toBe(false);
  });
});

describe('旋律を変えたか（判断点3：高さ・長さ・位置・タイだけ）', () => {
  it('同じ楽譜・音のidだけ違う・コードだけ違う・異名同音の綴り直し・アーティキュレーションでは変えていない', () => {
    const a = melody();
    expect(melodyChanged(a, structuredClone(a))).toBe(false);
    const ids = structuredClone(a);
    ids.events = ids.events.map((e, i) => ({ ...e, id: `x${i}` }));
    expect(melodyChanged(a, ids)).toBe(false);
    const chord = structuredClone(a);
    chord.chords = [{ id: 'k', at: 0, root: { step: 'C', alter: 0 }, kind: 'major' }];
    expect(melodyChanged(a, chord)).toBe(false);
    const enh = structuredClone(a);
    enh.events[1] = { ...enh.events[1]!, pitch: P('Fb4') };
    expect(melodyChanged(a, enh)).toBe(false);
    const artic = structuredClone(a);
    artic.events[0] = { ...artic.events[0]!, artic: ['accent'] };
    expect(melodyChanged(a, artic)).toBe(false);
  });
  it('高さ・長さ・位置・タイ・休符にした・前打音を足したは変えた', () => {
    const a = melody();
    const pitch = structuredClone(a);
    pitch.events[1] = { ...pitch.events[1]!, pitch: P('F4') };
    expect(melodyChanged(a, pitch)).toBe(true);
    const len = structuredClone(a);
    len.events[3] = { ...len.events[3]!, len: 240 };
    expect(melodyChanged(a, len)).toBe(true);
    const tie = structuredClone(a);
    tie.events[0] = { ...tie.events[0]!, tie: { start: true, stop: false } };
    expect(melodyChanged(a, tie)).toBe(true);
    const rest = structuredClone(a);
    rest.events[2] = { id: 'c', at: 960, len: 480, rest: true };
    expect(melodyChanged(a, rest)).toBe(true);
    const grace = structuredClone(a);
    grace.events[0] = { ...grace.events[0]!, graces: [{ id: 'g', pitch: P('B3') }] };
    expect(melodyChanged(a, grace)).toBe(true);
  });
});
