// Phase 5 R1：12キー練習の芯（practice/twelve.ts）を確かめる（AT-08の単体の部分）。
// ①キーの並び：各順番で12キーを重ならず網羅し、開始キーから始まる。ランダムは乱数の種を変えた多数回でも一巡で重ならない
// ②予定（セグメントの列）：各キーの反復回数、カウントインの3種（最初だけ・各キー・各反復）、終わったら止める／繰り返す
// ③移調は1キーずつ先回り：最初のキーだけをその場で計算し、次のキーは今のキーが鳴り始めた後に裏で用意する
// ④再生中の変更（反復回数・カウントイン）は次のキーの頭から
// ⑤キーの名前と移調の向き（判断点2・3）
import { describe, expect, it } from 'vitest';
import { DEFAULT_PRACTICE, DEFAULT_TWELVE, type PracticeSettings, type TwelveSetting } from '../../../src/practice/settings';
import { countInFor, keyOf, keyOrder, randomOrder, seededRandom, transposeTo, TwelveRun, twelvePlayOptions, twelveRun } from '../../../src/practice/twelve';
import { Schedule } from '../../../src/core/timeline/schedule';
import { keyLabel } from '../../../src/practice/transpose-view';
import { phrase } from '../core/timeline-phrases';
import type { Score } from '../../../src/core/model/score';

const tw = (over: Partial<TwelveSetting> = {}): TwelveSetting => ({ ...DEFAULT_TWELVE, enabled: true, ...over });
const isPerm = (xs: number[]) => xs.length === 12 && new Set(xs).size === 12 && xs.every((x) => Number.isInteger(x) && x >= 0 && x < 12);
const diffs = (xs: number[]) => xs.slice(1).map((x, i) => (((x - xs[i]!) % 12) + 12) % 12);

/** Cメジャー（調号なし）、C4 E4 G4 C5 の1小節 */
const C_MAJOR: Score = { ...phrase(['4/4'], [['C4 960', 'E4 960', 'G4 960', 'C5 960']]), referenceKey: { tonic: { step: 'C', alter: 0 }, mode: 'major' } };
const midis = (s: Score) => s.events.filter((e) => e.pitch).map((e) => 12 * (e.pitch!.octave + 1) + ({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 })[e.pitch!.step] + e.pitch!.alter);

describe('キーの並び', () => {
  it('4度圏（既定）：基準キーから完全4度ずつ', () => {
    const o = keyOrder(tw(), 0);
    expect(o).toEqual([0, 5, 10, 3, 8, 1, 6, 11, 4, 9, 2, 7]);
  });
  for (const [order, step] of [['up', 1], ['down', 11], ['fourths', 5], ['fifths', 7]] as const)
    for (let start = 0; start < 12; start++)
      it(`${order}・開始 ${start}：12キーを重ならず、開始キーから`, () => {
        const o = keyOrder(tw({ order, start }), 3);
        expect(isPerm(o)).toBe(true);
        expect(o[0]).toBe(start);
        expect(new Set(diffs(o))).toEqual(new Set([step]));
      });
  it('開始キーが null なら、フレーズの基準キーから', () => {
    expect(keyOrder(tw({ order: 'up', start: null }), 7)[0]).toBe(7);
  });
  it('任意の順：並べた順のうち、開始キーの所から一周する', () => {
    const custom = [3, 0, 11, 7, 1, 2, 4, 5, 6, 8, 9, 10];
    expect(keyOrder(tw({ order: 'custom', custom, start: 7 }), 0)).toEqual([7, 1, 2, 4, 5, 6, 8, 9, 10, 3, 0, 11]);
    expect(keyOrder(tw({ order: 'custom', custom, start: null }), 3)).toEqual(custom);
  });
  it('ランダム：乱数の種を変えた2,000回で、どれも一巡で重ならない。並びはばらける', () => {
    const seen = new Set<string>();
    const firsts = new Array(12).fill(0);
    for (let seed = 1; seed <= 2000; seed++) {
      const o = keyOrder(tw({ order: 'random', start: 5 }), 0, seededRandom(seed));
      expect(isPerm(o)).toBe(true);
      seen.add(o.join(','));
      firsts[o[0]!]++;
    }
    expect(seen.size).toBeGreaterThan(1990);
    // 最初のキーは開始キーに縛られない（12キーとも何度も出る）
    for (const n of firsts) expect(n).toBeGreaterThan(100);
  });
  it('ランダムの次の一巡：前の一巡の最後のキーを最初に置かない（2,000回）', () => {
    for (let seed = 1; seed <= 2000; seed++) {
      const rnd = seededRandom(seed);
      const prevLast = seed % 12;
      const o = randomOrder(rnd, prevLast);
      expect(isPerm(o)).toBe(true);
      expect(o[0]).not.toBe(prevLast);
    }
  });
  it('同じ種なら同じ並び（テストで結果を決められる）', () => {
    expect(randomOrder(seededRandom(42))).toEqual(randomOrder(seededRandom(42)));
  });
});

describe('カウントインの入れ方', () => {
  const cases: [TwelveSetting['countInEvery'], [number, number, number][]][] = [
    ['first', [[0, 0, 2], [0, 1, 0], [1, 0, 0], [1, 1, 0]]],
    ['key', [[0, 0, 2], [0, 1, 0], [1, 0, 2], [1, 1, 0]]],
    ['repeat', [[0, 0, 2], [0, 1, 2], [1, 0, 2], [1, 1, 2]]],
  ];
  for (const [every, rows] of cases)
    it(every, () => {
      for (const [seg, rep, want] of rows) expect(countInFor(every, 2, seg === 0 && rep === 0, rep)).toBe(want);
    });
  it('カウントインの小節数が0なら、どこにも入れない', () => {
    for (const every of ['first', 'key', 'repeat'] as const) expect(countInFor(every, 0, true, 0)).toBe(0);
  });
});

/** 楽譜の代わりに「何キーか」を覚えた印を返す、計算の回数を数える */
function fakeRun(setting: TwelveSetting, countIn: 0 | 1 | 2 = 1, seed = 7) {
  const computed: number[] = [];
  const deferred: (() => void)[] = [];
  const run = new TwelveRun({
    score: C_MAJOR,
    setting,
    countIn,
    seed,
    scoreFor: (pc) => {
      computed.push(pc);
      return { ...C_MAJOR, measures: [...C_MAJOR.measures], _pc: pc } as Score;
    },
    defer: (fn) => deferred.push(fn),
  });
  const flush = () => deferred.splice(0).forEach((f) => f());
  const pcOf = (s: Score | undefined) => (s as unknown as { _pc: number } | undefined)?._pc;
  return { run, computed, flush, pcOf };
}

describe('予定（セグメントの列）', () => {
  for (const repeat of [1, 2, 3, 8])
    for (const order of ['up', 'down', 'fourths', 'fifths', 'random', 'custom'] as const)
      it(`${order}・各キー${repeat}回：12キー×${repeat}で止まる`, () => {
        const { run, pcOf, flush } = fakeRun(tw({ order, repeat }));
        const got: number[] = [];
        for (let i = 0; ; i++) {
          const s = run.at(i);
          flush();
          if (!s) break;
          got.push(pcOf(s.score)!);
          const info = run.segment(i)!;
          expect(info.rep).toBe(i % repeat);
          expect(info.keyIndex).toBe(Math.floor(i / repeat));
          expect(info.pc).toBe(pcOf(s.score));
          expect(s.joinNext).toBe(info.rep < repeat - 1);
        }
        expect(got).toHaveLength(12 * repeat);
        const keys = got.filter((_, i) => i % repeat === 0);
        expect(isPerm(keys)).toBe(true);
        for (let k = 0; k < 12; k++) for (let r = 0; r < repeat; r++) expect(got[k * repeat + r]).toBe(keys[k]);
        expect(run.at(12 * repeat)).toBeNull();
      });

  it('終わったら繰り返す：一巡の後も続き、ランダムは一巡ごとに並べ直し、続けて同じキーにしない', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const { run, pcOf, flush } = fakeRun(tw({ order: 'random', repeat: 1, atEnd: 'loop' }), 0, seed);
      const got: number[] = [];
      for (let i = 0; i < 12 * 5; i++) {
        got.push(pcOf(run.at(i)!.score)!);
        flush();
      }
      for (let c = 0; c < 5; c++) expect(isPerm(got.slice(c * 12, c * 12 + 12))).toBe(true);
      for (let i = 1; i < got.length; i++) expect(got[i]).not.toBe(got[i - 1]);
      expect(run.segment(12)!.cycle).toBe(1);
    }
  });

  it('終わったら繰り返す（4度圏）：同じ並びで2周目に入る', () => {
    const { run, pcOf, flush } = fakeRun(tw({ repeat: 1, atEnd: 'loop' }));
    const got = Array.from({ length: 24 }, (_, i) => {
      const s = run.at(i)!;
      flush();
      return pcOf(s.score);
    });
    expect(got.slice(12)).toEqual(got.slice(0, 12));
  });

  it('カウントイン（各キー・2小節）：各キーの1回目の前だけ', () => {
    const { run } = fakeRun(tw({ repeat: 2, countInEvery: 'key' }), 2);
    const ci = Array.from({ length: 24 }, (_, i) => run.at(i)!.countIn);
    expect(ci).toEqual(Array.from({ length: 24 }, (_, i) => (i % 2 === 0 ? 2 : 0)));
  });

  it('同じ番号を何度聞いても同じものを返し、計算し直さない', () => {
    const { run, computed, flush } = fakeRun(tw());
    const a = run.at(0);
    flush();
    expect(run.at(0)).toBe(a);
    expect(run.at(1)!.score).toBe(a!.score);
    expect(computed).toEqual([0, 5]);
  });
});

describe('移調は1キーずつ先回り', () => {
  it('最初は1キーだけ計算し、次のキーは鳴り始めた後に裏で用意する。12キーで計算は12回', () => {
    const { run, computed, flush } = fakeRun(tw({ repeat: 2 }));
    run.at(0);
    expect(computed).toEqual([0]); // 最初のキーだけ（すぐ鳴らし始める）
    flush(); // 裏で次のキー
    expect(computed).toEqual([0, 5]);
    run.at(1); // 同じキーの2回目：計算しない
    flush();
    expect(computed).toEqual([0, 5]);
    run.at(2); // 次のキーは用意済み → さらに次を裏で
    expect(computed).toEqual([0, 5]);
    flush();
    expect(computed).toEqual([0, 5, 10]);
    for (let i = 3; i < 30; i++) {
      run.at(i);
      flush();
    }
    expect(computed).toHaveLength(12);
    expect(new Set(computed).size).toBe(12);
  });

  it('裏の用意が間に合わなければ、その場で計算する（音は抜けない）', () => {
    const { run, computed, pcOf } = fakeRun(tw({ repeat: 1 }));
    run.at(0);
    const s = run.at(1); // flush しない＝まだ用意できていない
    expect(pcOf(s!.score)).toBe(5);
    expect(computed).toEqual([0, 5]);
  });

  it('止めた後（stop）は、裏の用意をしない', () => {
    const { run, computed, flush } = fakeRun(tw());
    run.at(0);
    run.dispose();
    flush();
    expect(computed).toEqual([0]);
  });
});

describe('再生中の変更は次のキーの頭から', () => {
  it('反復回数：今のキーは前の回数のまま、次のキーから新しい回数', () => {
    const { run, flush } = fakeRun(tw({ repeat: 2 }));
    run.at(0);
    flush();
    run.update(tw({ repeat: 3 }), 1);
    run.at(1);
    expect(run.segment(1)!.repeats).toBe(2);
    expect(run.at(2)!.joinNext).toBe(true);
    expect(run.segment(2)).toMatchObject({ keyIndex: 1, rep: 0, repeats: 3 });
    expect(run.segment(4)).toMatchObject({ keyIndex: 1, rep: 2 });
  });
  it('カウントイン：次のキーから', () => {
    const { run } = fakeRun(tw({ repeat: 2, countInEvery: 'first' }), 1);
    expect(run.at(0)!.countIn).toBe(1);
    run.update(tw({ repeat: 2, countInEvery: 'repeat' }), 2);
    expect(run.at(1)!.countIn).toBe(0); // 今のキー
    expect(run.at(2)!.countIn).toBe(2);
    expect(run.at(3)!.countIn).toBe(2);
  });
});

describe('キーの名前と移調の向き', () => {
  it('長調：D♭・G♭・Bなど調号の少ない方、6個どうしはG♭', () => {
    expect(Array.from({ length: 12 }, (_, pc) => keyLabel(keyOf(pc, 'major')))).toEqual(['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B']);
  });
  it('短調：C♯m・F♯m・G♯m、6個どうしはE♭m', () => {
    expect(Array.from({ length: 12 }, (_, pc) => keyLabel(keyOf(pc, 'minor')))).toEqual(['Cm', 'C♯m', 'Dm', 'E♭m', 'Em', 'Fm', 'F♯m', 'Gm', 'G♯m', 'Am', 'B♭m', 'Bm']);
  });
  it('元のキーから近い方へ（−5〜＋6半音）', () => {
    const base = midis(C_MAJOR);
    for (let pc = 0; pc < 12; pc++) {
      const moved = midis(transposeTo(C_MAJOR, pc));
      const want = pc > 6 ? pc - 12 : pc;
      expect(moved).toEqual(base.map((m) => m + want));
    }
  });
  it('基準キーと同じなら、元の楽譜をそのまま返す', () => {
    expect(transposeTo(C_MAJOR, 0)).toBe(C_MAJOR);
  });
  it('移した先のキーの名前が基準キーになる', () => {
    expect(transposeTo(C_MAJOR, 6).referenceKey).toEqual({ tonic: { step: 'G', alter: -1 }, mode: 'major' });
    expect(transposeTo(C_MAJOR, 11).referenceKey).toEqual({ tonic: { step: 'B', alter: 0 }, mode: 'major' });
  });
  it('TwelveRun の既定の計算は transposeTo（基準キーの所はそのまま）', () => {
    const run = new TwelveRun({ score: C_MAJOR, setting: tw({ repeat: 1 }), countIn: 0, defer: () => {} });
    expect(run.at(0)!.score).toBe(C_MAJOR);
    expect(midis(run.at(1)!.score)).toEqual(midis(C_MAJOR).map((m) => m + 5));
    expect(run.segment(1)!.key).toEqual({ tonic: { step: 'F', alter: 0 }, mode: 'major' });
  });
});

describe('長く鳴らしても増え続けない', () => {
  it('「最初から繰り返す」で100巡しても、覚えているのは今の近くだけ', () => {
    const { run, flush } = fakeRun(tw({ repeat: 1, atEnd: 'loop' }));
    for (let i = 0; i < 1200; i++) {
      run.at(i);
      flush();
    }
    expect(run.segment(1199)).toMatchObject({ cycle: 99, keyIndex: 11 });
    expect(run.segment(0)).toBeUndefined();
  });
});

describe('予定係とつないで鳴らす（本物の移調）', () => {
  it('4度圏・各キー2回：24回分が途切れずに並び、各回の高さは近い方へ移調したもの', () => {
    const two: Score = { ...phrase(['4/4'], [['C4 960', 'E4 960', 'G4 960', 'C5 960'], ['D4 3840']]), referenceKey: C_MAJOR.referenceKey };
    const s: PracticeSettings = { ...DEFAULT_PRACTICE, bpm: 120, countIn: 1, twelve: tw() };
    const run = twelveRun(two, s, { defer: (fn) => fn() });
    const opts = twelvePlayOptions(two, s, run);
    expect(opts.loop).toBeNull();
    const items = new Schedule(two, { bpm: opts.bpm, segments: opts.segments!, loop: opts.loop ?? null }, 0).take(Infinity);
    const notes = items.filter((i) => i.kind === 'note');
    expect(items.filter((i) => i.kind === 'count')).toHaveLength(4); // 最初だけ1小節
    expect(notes).toHaveLength(24 * 5);
    const order = [0, 5, 10, 3, 8, 1, 6, 11, 4, 9, 2, 7];
    for (let p = 0; p < 24; p++) {
      const pc = order[Math.floor(p / 2)]!;
      const shiftBy = pc > 6 ? pc - 12 : pc;
      const mine = notes.filter((n) => n.pass === p);
      expect(mine.map((n) => n.midi)).toEqual([60, 64, 67, 72, 62].map((m) => m + shiftBy));
      expect(mine[0]!.time).toBeCloseTo(2 + p * 4, 6); // カウントイン2秒の後、1回4秒で途切れない
    }
  });

  it('小節の範囲を指定したループがあれば、その範囲を各キーで。途中の位置・全体のカウントインは使わない', () => {
    const two: Score = { ...phrase(['4/4'], [['C4 960', 'E4 960', 'G4 960', 'C5 960'], ['D4 3840']]), referenceKey: C_MAJOR.referenceKey };
    const run = twelveRun(two, DEFAULT_PRACTICE, { defer: () => {} });
    const o = twelvePlayOptions(two, { ...DEFAULT_PRACTICE, loop: { kind: 'range', fromMeasure: 1, toMeasure: 1 } }, run);
    expect(o.loop).toEqual({ from: 3840, to: 7680 });
    expect(o.segments).toBe(run);
    expect(o.countIn).toBeUndefined();
    expect(o.from).toBeUndefined();
    expect(twelvePlayOptions(two, { ...DEFAULT_PRACTICE, loop: { kind: 'all' } }, run).loop).toBeNull();
  });
});
