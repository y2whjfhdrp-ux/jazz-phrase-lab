// P2：端末ごとの再生の設定（Phase 3設計§3.2・§3.3）。フレーズごとの「最後に使った設定」と既定の練習設定。
import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_PRACTICE,
  PRACTICE_DEFAULTS_KEY,
  PRACTICE_KEY,
  PRACTICE_MAX,
  loadDefaults,
  loadPractice,
  normalizePractice,
  saveDefaults,
  savePractice,
  type PracticeSettings,
} from '../../../src/practice/settings';

/** localStorage の代わり（vitest は node で動くので） */
class MemoryStorage {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}

let mem: MemoryStorage;
beforeEach(() => {
  mem = new MemoryStorage();
});

const custom: PracticeSettings = {
  bpm: 96,
  swing: 0.62,
  metronome: false,
  countIn: 2,
  loop: { kind: 'range', fromMeasure: 1, toMeasure: 2 },
  transpose: { key: { tonic: { step: 'B', alter: -1 }, mode: 'major' }, semitones: 0, octave: -1 },
};

describe('フレーズごとの設定', () => {
  it('覚えた設定を、そのフレーズを開くと読める。ほかのフレーズは既定のまま', () => {
    savePractice('p1', custom, mem);
    expect(loadPractice('p1', mem)).toEqual(custom);
    expect(loadPractice('p2', mem)).toEqual(DEFAULT_PRACTICE);
  });
  it('読んだ値を書き換えても、覚えた中身は変わらない', () => {
    savePractice('p1', custom, mem);
    const s = loadPractice('p1', mem);
    s.bpm = 200;
    expect(loadPractice('p1', mem).bpm).toBe(96);
  });
  it('覚えるのは直近500フレーズまで。古いものから捨て、使い直したものは新しい扱い', () => {
    for (let i = 0; i < PRACTICE_MAX; i++) savePractice(`p${i}`, { ...custom, bpm: 41 + (i % 200) }, mem);
    savePractice('p0', custom, mem); // p0 を使い直す
    savePractice('new', custom, mem); // 501件目：いちばん古い p1 が消える
    expect(loadPractice('p1', mem)).toEqual(DEFAULT_PRACTICE);
    expect(loadPractice('p0', mem)).toEqual(custom);
    expect(loadPractice('new', mem)).toEqual(custom);
    expect(JSON.parse(mem.getItem(PRACTICE_KEY)!).length).toBe(PRACTICE_MAX);
  });
  it('壊れた中身（JSONでない・形が違う）は既定に戻す。投げない', () => {
    mem.setItem(PRACTICE_KEY, '{oops');
    expect(loadPractice('p1', mem)).toEqual(DEFAULT_PRACTICE);
    mem.setItem(PRACTICE_KEY, JSON.stringify({ p1: custom }));
    expect(loadPractice('p1', mem)).toEqual(DEFAULT_PRACTICE);
    // 壊れていても、上書きして覚え直せる
    savePractice('p1', custom, mem);
    expect(loadPractice('p1', mem)).toEqual(custom);
  });
  it('localStorageが使えない（プライベートブラウズなど）ときも投げない', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {},
    };
    expect(() => savePractice('p1', custom, broken)).not.toThrow();
    expect(loadPractice('p1', broken)).toEqual(DEFAULT_PRACTICE);
  });
});

describe('既定の練習設定', () => {
  it('まだ練習していないフレーズは既定の練習設定（BPM・Swing・メトロノーム・カウントイン）を使う', () => {
    saveDefaults({ ...DEFAULT_PRACTICE, bpm: 160, swing: 0.67, metronome: false, countIn: 0 }, mem);
    expect(loadDefaults(mem)).toMatchObject({ bpm: 160, swing: 0.67, metronome: false, countIn: 0 });
    expect(loadPractice('never', mem)).toEqual({ ...DEFAULT_PRACTICE, bpm: 160, swing: 0.67, metronome: false, countIn: 0 });
  });
  it('既定にはループ・移調を覚えない（フレーズごとのものなので）', () => {
    saveDefaults(custom, mem);
    const d = loadDefaults(mem);
    expect(d.loop).toEqual({ kind: 'off' });
    expect(d.transpose).toEqual(DEFAULT_PRACTICE.transpose);
    expect(Object.keys(JSON.parse(mem.getItem(PRACTICE_DEFAULTS_KEY)!)).sort()).toEqual(['bpm', 'countIn', 'metronome', 'swing']);
  });
  it('一度練習したフレーズは、既定を変えても自分の設定のまま', () => {
    savePractice('p1', custom, mem);
    saveDefaults({ ...DEFAULT_PRACTICE, bpm: 200 }, mem);
    expect(loadPractice('p1', mem).bpm).toBe(96);
  });
});

describe('値の手直し（範囲の外・形の違う値）', () => {
  it('範囲の外は端に寄せ、半端は丸める', () => {
    const s = normalizePractice({ bpm: 999.6, swing: 0.9, countIn: 2, metronome: true }, DEFAULT_PRACTICE);
    expect(s.bpm).toBe(320);
    expect(s.swing).toBe(0.75);
    expect(normalizePractice({ bpm: 10, swing: 0.3 }, DEFAULT_PRACTICE)).toMatchObject({ bpm: 40, swing: 0.5 });
    expect(normalizePractice({ bpm: 100.4, swing: 0.6234 }, DEFAULT_PRACTICE)).toMatchObject({ bpm: 100, swing: 0.62 });
  });
  it('形の違う値は、その項目だけ元の値にする', () => {
    const s = normalizePractice(
      { bpm: '90', swing: 'x', metronome: 1, countIn: 3, loop: { kind: 'range', fromMeasure: 3, toMeasure: 1 }, transpose: { key: { tonic: 'C' }, semitones: 30, octave: 9 } },
      custom,
    );
    expect(s.bpm).toBe(96);
    expect(s.swing).toBe(0.62);
    expect(s.metronome).toBe(false);
    expect(s.countIn).toBe(2);
    // 開始と終了が逆なら入れ替える
    expect(s.loop).toEqual({ kind: 'range', fromMeasure: 1, toMeasure: 3 });
    expect(s.transpose).toEqual({ key: null, semitones: 11, octave: 2 });
  });
  it('Evenは null のまま。ループ全体・なしはそのまま', () => {
    expect(normalizePractice({ swing: null, loop: { kind: 'all' } }, custom)).toMatchObject({ swing: null, loop: { kind: 'all' } });
    expect(normalizePractice({ loop: { kind: 'off' } }, custom).loop).toEqual({ kind: 'off' });
  });
});
