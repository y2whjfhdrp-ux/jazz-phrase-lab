// 分け直しの規則（設計文書§4.3）のテスト。規則の本文は src/core/edit/renotate.ts の先頭
import { describe, expect, it } from 'vitest';
import { makeContext } from '../../../src/core/edit/apply';
import { notate, renotate, splitInMeasure, toSounding, type SoundingNote } from '../../../src/core/edit/renotate';
import { checkScore, parseScore } from '../../../src/core/model/check';
import type { Score } from '../../../src/core/model/score';
import type { Meter } from '../../../src/core/model/tick';
import { FIXTURE_NAMES, P, emptyScore, loadFixture, measures } from './fixtures';

/** 小節の中の位置s〜e（拍、四分音符＝1）を分けた結果（拍） */
const split = (time: Meter, s: number, e: number, pickup = 0) => {
  const m = measures(time, 1, pickup)[0]!;
  return splitInMeasure(m, s * 960, e * 960).map((x) => x / 960);
};

describe('規則2：拍のまとまりの境目をまたぐ音は分ける', () => {
  it('4/4：2拍裏からの4分音符 → 8分＋8分（3拍目の頭で分ける）', () => {
    expect(split('4/4', 1.5, 2.5)).toEqual([0.5, 0.5]);
  });
  it('4/4：1拍裏からの4分音符は分けない（8分・4分・8分）', () => {
    expect(split('4/4', 0.5, 1.5)).toEqual([1]);
  });
  it('4/4：2拍目からの2分音符 → 4分＋4分', () => {
    expect(split('4/4', 1, 3)).toEqual([1, 1]);
  });
  it('4/4：拍の頭から小節の終わりまでなら分けない（2拍目からの付点2分。MuseScoreと同じ）', () => {
    expect(split('4/4', 1, 4)).toEqual([3]);
    expect(split('4/4', 1.5, 4)).toEqual([0.5, 2]);
  });
  it('4/4：まとまりの頭からなら分けない（全音符・3拍目の2分・1拍目の付点2分）', () => {
    expect(split('4/4', 0, 4)).toEqual([4]);
    expect(split('4/4', 2, 4)).toEqual([2]);
    expect(split('4/4', 0, 3)).toEqual([3]);
  });
  it('3/4：付点2分は分けない、2拍裏からの4分 → 8分＋8分', () => {
    expect(split('3/4', 0, 3)).toEqual([3]);
    expect(split('3/4', 1, 3)).toEqual([2]);
    expect(split('3/4', 0.5, 1.5)).toEqual([0.5, 0.5]);
  });
  it('6/8：4分＋8分のまとまり、2つ目のまとまりへまたぐ音は分ける', () => {
    expect(split('6/8', 0, 1.5)).toEqual([1.5]);
    expect(split('6/8', 1, 2)).toEqual([0.5, 0.5]);
  });
  it('7/8（2＋2＋3）：2つ目の頭からの付点4分は3つ目にまたぐので分ける', () => {
    expect(split('7/8', 1, 2.5)).toEqual([1, 0.5]);
    expect(split('7/8', 2, 3.5)).toEqual([1.5]);
    expect(split('7/8', 0, 2)).toEqual([2]);
  });
  it('5/4（3＋2）：1拍目からの付点2分は分けない、2拍目からの付点2分は分ける', () => {
    expect(split('5/4', 0, 3)).toEqual([3]);
    expect(split('5/4', 1, 4)).toEqual([2, 1]);
  });
});

describe('規則3・4：細かい拍と、書ける長さ', () => {
  it('4/4：1拍目の裏の16分からの8分 → 16分＋16分（2拍目の頭で分ける）', () => {
    expect(split('4/4', 0.75, 1.25)).toEqual([0.25, 0.25]);
  });
  it('付点1つで書けない長さは長い順に分ける（4分＋16分）', () => {
    expect(split('4/4', 0, 1.25)).toEqual([1, 0.25]);
  });
  it('弱起（4/4の1拍）は小節の後ろ側として数える', () => {
    expect(split('4/4', 0, 1, 1)).toEqual([1]);
  });
});

describe('notate：鳴る音 → 記譜どおり', () => {
  const ms = measures('4/4', 2);
  it('小節線をまたぐ音はタイでつなぎ、最初の片がidを引き継ぐ（規則1）', () => {
    const notes: SoundingNote[] = [
      { id: 'a', at: 0, len: 3360, rest: undefined } as SoundingNote,
      { id: 'x', at: 3360, len: 960, pitch: P('F4'), artic: ['accent'] },
      { id: 'b', at: 4320, len: 3360 },
    ];
    const ev = notate(notes, ms, makeContext(emptyScore()));
    const xs = ev.filter((e) => e.pitch);
    expect(xs.map((e) => [e.id, e.at, e.len, e.tie, e.artic])).toEqual([
      ['x', 3360, 480, { start: true, stop: false }, ['accent']],
      [expect.stringMatching(/^n\d+$/), 3840, 480, { start: false, stop: true }, undefined],
    ]);
  });
  it('小節全体の休みは全休符1つ（規則5）', () => {
    const ev = notate([{ id: 'r', at: 0, len: 7680 }], ms, makeContext(emptyScore()));
    expect(ev.map((e) => [e.at, e.len, e.measureRest])).toEqual([[0, 3840, true], [3840, 3840, true]]);
  });
});

describe('POC-04の譜例：toSounding → renotate で、触っていない小節は元のまま', () => {
  for (const name of FIXTURE_NAMES) {
    it(name, () => {
      const r = parseScore(loadFixture(name));
      if (!r.ok) throw new Error('譜例が読めません');
      const s = r.score;
      const events = renotate(s, toSounding(s.events), s.measures, makeContext(s));
      expect(events).toEqual(s.events);
    });
  }

  it('X01：1音の高さを変えると、その音の小節だけ書き直し、結果は約束を守る', () => {
    const r = parseScore(loadFixture('X01'));
    if (!r.ok) throw new Error();
    const s = r.score;
    const sounding = toSounding(s.events);
    const i = sounding.findIndex((n) => n.pitch && n.at >= 3840 * 3 && !n.fixed);
    const target = sounding[i]!;
    const edited = sounding.map((n, j) => (j === i ? { ...n, pitch: P('C5') } : n));
    const events = renotate(s, edited, s.measures, makeContext(s));
    const next: Score = { ...s, events };
    expect(checkScore(next)).toEqual([]);
    const touched = new Set(
      s.measures.flatMap((m, k) => (m.at < target.at + target.len && m.at + m.len > target.at ? [k] : [])),
    );
    s.measures.forEach((m, k) => {
      const inM = (list: typeof events) => list.filter((e) => e.at >= m.at && e.at < m.at + m.len);
      if (!touched.has(k)) expect(inM(events)).toEqual(inM(s.events));
    });
    expect(events.find((e) => e.id === target.id)!.pitch).toEqual(P('C5'));
  });
});

describe('ランダムな鳴る音の列でも、書き直した結果は必ず約束を守る', () => {
  const METERS_TO_TRY: Meter[] = ['2/2', '2/4', '3/4', '4/4', '5/4', '7/4', '6/8', '7/8', '9/8', '12/8'];
  // 再現できる乱数（毎回同じ結果）
  let seed = 12345;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  for (const time of METERS_TO_TRY) {
    it(time, () => {
      for (let round = 0; round < 50; round++) {
        const base = emptyScore(time, 4, rand() < 0.5 ? 480 : 0);
        const end = base.measures.at(-1)!.at + base.measures.at(-1)!.len;
        const notes: SoundingNote[] = [];
        let at = 0;
        while (at < end) {
          const len = Math.min(end - at, (1 + Math.floor(rand() * 16)) * 120);
          notes.push(rand() < 0.2 ? { id: `s${notes.length}`, at, len } : { id: `s${notes.length}`, at, len, pitch: P('G4') });
          at += len;
        }
        const events = renotate(base, notes, base.measures, makeContext(base));
        const next: Score = { ...base, events };
        expect(checkScore(next)).toEqual([]);
        // 鳴る音に戻すと元と同じ（休符は分けたままなので、音だけ比べる）
        const pitched = (list: SoundingNote[]) => list.filter((n) => n.pitch).map((n) => [n.id, n.at, n.len]);
        expect(pitched(toSounding(events))).toEqual(pitched(notes));
      }
    });
  }
});

describe('規則がMuseScoreの書き方と合う：POC-04の譜例を全部の小節で書き直しても同じになる', () => {
  for (const name of FIXTURE_NAMES) {
    it(name, () => {
      const r = parseScore(loadFixture(name));
      if (!r.ok) throw new Error();
      const s = r.score;
      const written = notate(toSounding(s.events), s.measures, makeContext(s));
      const shape = (list: typeof written) =>
        list.map((e) => [e.at, e.len, e.rest ?? false, e.tie ?? null, e.tuplet ? 'tuplet' : null]);
      expect(shape(written)).toEqual(shape(s.events));
    });
  }
});
