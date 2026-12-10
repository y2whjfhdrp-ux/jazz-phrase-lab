// Phase 5 R1：予定係（core/timeline/schedule.ts）の「セグメントの列」（12キー練習の各キー・各反復）を確かめる。
// ①同じ楽譜を並べたときは、今までのループN回と同じ予定になる（時刻・高さ・長さ）
// ②楽譜を半音ずつずらしたときも時刻は同じで、高さだけがずれる（キーの切れ目で音が重ならない・抜けない）
// ③途中のカウントインは、前のセグメントの終わりから、1曲を単独で鳴らしたときと同じ形で入る（弱起も）
// ④次のセグメントの楽譜は、鳴る直前（0.2秒先を取り出すとき）に初めて受け取る
// ⑤いまどのセグメントか（segmentAt）
import { describe, expect, it } from 'vitest';
import { Schedule, type PlanItem, type ScheduleSegment, type SegmentSource } from '../../../src/core/timeline/schedule';
import type { Score } from '../../../src/core/model/score';
import { TPQ } from '../../../src/core/model/tick';
import { Q, phrase } from './timeline-phrases';

const START = 1.25;
const TOL = 1e-6;
const all = (s: Schedule) => s.take(Infinity);
const notesOf = (items: PlanItem[]) => items.filter((i) => i.kind === 'note' || i.kind === 'grace');
const BAR = 4 * TPQ;

const BARS2: Score = phrase(['4/4'], [
  ['C4 960', 'D4 960', 'E4 960', 'F4 960'],
  ['G4 960', 'A4 960', 'B4 960', 'C5 960'],
]);
const SCORES: [string, Score][] = [
  ...Object.entries(Q).filter((e): e is [string, Score] => 'measures' in e[1]),
  ['BARS2', BARS2],
];

/** 楽譜の音を半音 n だけずらす（移調の代わり。時刻の検査なので綴りは見ない） */
function shift(score: Score, n: number): Score {
  return {
    ...score,
    events: score.events.map((e) =>
      e.pitch
        ? {
            ...e,
            pitch: { ...e.pitch, alter: e.pitch.alter + n },
            ...(e.graces ? { graces: e.graces.map((g) => ({ ...g, pitch: { ...g.pitch, alter: g.pitch.alter + n } })) } : {}),
          }
        : e,
    ),
  };
}

/** 決まった列を渡す口。受け取った番号を書き留める */
function source(list: ScheduleSegment[]) {
  const asked: number[] = [];
  const src: SegmentSource = {
    at(i) {
      asked.push(i);
      return list[i] ?? null;
    },
  };
  return { src, asked };
}

const key = (x: PlanItem) => `${x.time.toFixed(6)}|${x.kind}|${x.midi ?? ''}`;
const sorted = (a: PlanItem[]) => [...a].sort((x, y) => key(x).localeCompare(key(y)));

describe('同じ楽譜を並べると、ループN回と同じ', () => {
  for (const [name, score] of SCORES)
    for (const n of [1, 2, 5])
      it(`${name} × ${n}（カウントインは最初だけ1小節）`, () => {
        const last = score.measures.at(-1)!;
        const loop = { from: score.measures[0]!.at, to: last.at + last.len };
        const want = all(new Schedule(score, { bpm: 150, swing: 0.6, countIn: 1, metronome: true, loop, passes: n }, START));
        const list = Array.from({ length: n }, (_, i): ScheduleSegment => ({ score, countIn: i === 0 ? 1 : 0, joinNext: true }));
        const got = all(new Schedule(score, { bpm: 150, swing: 0.6, metronome: true, segments: source(list).src }, START));
        const a = sorted(got), b = sorted(want);
        expect(a.length).toBe(b.length);
        a.forEach((it, i) => {
          expect(it.kind).toBe(b[i]!.kind);
          expect(it.time).toBeCloseTo(b[i]!.time, 6);
          expect(it.midi).toBe(b[i]!.midi);
          if (it.dur !== undefined) expect(it.dur).toBeCloseTo(b[i]!.dur!, 6);
          expect(it.pass).toBe(b[i]!.pass);
        });
      });
});

describe('楽譜が違っても、キーの切れ目で途切れず・重ならない', () => {
  for (const [name, score] of SCORES)
    it(`${name}：12キー（半音ずつ）× 2回`, () => {
      const list: ScheduleSegment[] = [];
      for (let k = 0; k < 12; k++)
        for (let r = 0; r < 2; r++) list.push({ score: k ? shift(score, k) : score, countIn: 0, joinNext: r === 0 });
      const got = notesOf(all(new Schedule(score, { bpm: 200, segments: source(list).src }, START)));
      // 同じ楽譜の24回ループと時刻は同じ、高さは回ごとにずれる
      const last = score.measures.at(-1)!;
      const loop = { from: score.measures[0]!.at, to: last.at + last.len };
      const ref = notesOf(all(new Schedule(score, { bpm: 200, loop, passes: 24 }, START)));
      expect(got.length).toBe(ref.length);
      const g = [...got].sort((x, y) => x.pass - y.pass || x.time - y.time || x.midi! - y.midi!);
      const r = [...ref].sort((x, y) => x.pass - y.pass || x.time - y.time || x.midi! - y.midi!);
      g.forEach((it, i) => {
        expect(it.pass).toBe(r[i]!.pass);
        expect(it.time).toBeCloseTo(r[i]!.time, 6);
        expect(it.midi).toBe(r[i]!.midi! + Math.floor(it.pass / 2));
      });
      // 切れ目：前のキーの音は、次のキーの最初の音より後まで鳴らない（重ならない）。次のキーの頭は前のキーの終わりちょうど（抜けない）
      for (let p = 1; p < 24; p++) {
        const prev = got.filter((n) => n.pass === p - 1);
        const cur = got.filter((n) => n.pass === p);
        const firstCur = Math.min(...cur.map((n) => n.time));
        const endPrev = Math.max(...prev.map((n) => n.time + n.dur!));
        expect(endPrev).toBeLessThanOrEqual(firstCur + TOL);
        const firstPrev = Math.min(...prev.map((n) => n.time));
        const firstRef = Math.min(...r.filter((n) => n.pass === p - 1).map((n) => n.time));
        const nextRef = Math.min(...r.filter((n) => n.pass === p).map((n) => n.time));
        expect(firstCur - firstPrev).toBeCloseTo(nextRef - firstRef, 6);
      }
    });
});

describe('途中のカウントイン', () => {
  for (const [name, score] of SCORES)
    for (const bars of [1, 2] as const)
      it(`${name}：2つ目のセグメントの前に${bars}小節`, () => {
        const other = shift(score, 5);
        const { src } = source([
          { score, countIn: 0, joinNext: false },
          { score: other, countIn: bars, joinNext: false },
        ]);
        const got = all(new Schedule(score, { bpm: 132, swing: 0.62, metronome: true, segments: src }, START));
        // 1つ目だけを単独で鳴らした予定と、その終わりから2つ目を単独で（カウントイン付きで）鳴らした予定をつないだもの
        const firstAlone = new Schedule(score, { bpm: 132, swing: 0.62, metronome: true }, START);
        const a = all(firstAlone);
        const lastBar = Math.max(...firstAlone['segs'].map((s: { t1: number }) => s.t1));
        const b = all(new Schedule(other, { bpm: 132, swing: 0.62, metronome: true, countIn: bars }, lastBar)).map((x) => ({
          ...x,
          pass: x.pass === -1 ? -1 : 1,
        }));
        const want = sorted([...a, ...b]);
        const g = sorted(got);
        expect(g.length).toBe(want.length);
        g.forEach((it, i) => {
          expect(it.kind).toBe(want[i]!.kind);
          expect(it.time).toBeCloseTo(want[i]!.time, 6);
          expect(it.midi).toBe(want[i]!.midi);
          expect(it.pass).toBe(want[i]!.pass);
        });
      });

  it('弱起のフレーズ（Q07）は、カウントインの最後の小節の中から次のキーの弱起が入る', () => {
    const s = Q.Q07;
    const { src } = source([
      { score: s, countIn: 0, joinNext: false },
      { score: shift(s, 2), countIn: 1, joinNext: false },
    ]);
    const items = all(new Schedule(s, { bpm: 120, segments: src }, 0));
    const counts = items.filter((i) => i.kind === 'count');
    const second = notesOf(items).filter((n) => n.pass === 1);
    const ciEnd = counts.at(-1)!.time + 0.5; // 120 BPM の四分＝0.5秒
    // 弱起（八分1つ＝0.25秒）は、カウントインの終わりの0.25秒前に鳴る
    expect(Math.min(...second.map((n) => n.time))).toBeCloseTo(ciEnd - 0.25, 6);
    expect(counts).toHaveLength(4);
  });
});

describe('楽譜を受け取る時機', () => {
  it('次のセグメントは、その最初の小節を作るときに初めて受け取る', () => {
    const list = Array.from({ length: 4 }, (_, i): ScheduleSegment => ({ score: shift(BARS2, i), countIn: 0, joinNext: false }));
    const { src, asked } = source(list);
    // 120 BPM：1セグメント2小節＝4秒
    const s = new Schedule(BARS2, { bpm: 120, segments: src }, 0);
    expect(asked).toEqual([0]);
    s.take(3.5);
    expect(asked).toEqual([0]);
    s.take(4.2); // 4秒の頭を含む
    expect(asked).toEqual([0, 1]);
    s.take(7.9);
    expect(asked).toEqual([0, 1]);
    s.take(Infinity);
    expect(asked).toEqual([0, 1, 2, 3, 4]); // 4で null を受け取って終わる
    expect(s.finished).toBe(true);
  });

  it('カウントインのあるセグメントも、カウントインの頭が来るまで受け取らない', () => {
    const { src, asked } = source([
      { score: BARS2, countIn: 0, joinNext: false },
      { score: shift(BARS2, 1), countIn: 2, joinNext: false },
    ]);
    const s = new Schedule(BARS2, { bpm: 120, segments: src }, 0);
    s.take(3.9);
    expect(asked).toEqual([0]);
    const items = s.take(4.1);
    expect(asked).toEqual([0, 1]);
    // カウントインの1拍目だけが出る（音符はまだ8秒先）
    expect(items.filter((i) => i.kind === 'count').map((i) => i.time)).toEqual([4]);
    expect(notesOf(items).filter((n) => n.pass === 1)).toEqual([]);
  });

  it('最初から何もなければ、すぐ終わる', () => {
    const s = new Schedule(BARS2, { bpm: 120, segments: { at: () => null } }, 0);
    expect(s.take(Infinity)).toEqual([]);
    expect(s.finished).toBe(true);
  });

  it('鳴らす範囲（loop）を渡すと、各セグメントでその範囲だけ鳴らす', () => {
    const { src } = source([
      { score: BARS2, countIn: 0, joinNext: false },
      { score: shift(BARS2, 1), countIn: 0, joinNext: false },
    ]);
    const notes = notesOf(all(new Schedule(BARS2, { bpm: 120, loop: { from: BAR, to: 2 * BAR }, segments: src }, 0)));
    expect(notes.map((n) => n.midi)).toEqual([67, 69, 71, 72, 68, 70, 72, 73]);
    expect(notes[4]!.time).toBeCloseTo(2, 6);
  });
});

describe('いまどのセグメントか', () => {
  it('カウントインはその後のセグメントに入る。鳴り始める前は null', () => {
    const { src } = source([
      { score: BARS2, countIn: 1, joinNext: true },
      { score: BARS2, countIn: 0, joinNext: false },
      { score: shift(BARS2, 1), countIn: 1, joinNext: false },
    ]);
    const s = new Schedule(BARS2, { bpm: 120, segments: src }, 1);
    all(s);
    expect(s.segmentAt(0.5)).toBeNull();
    expect(s.segmentAt(1)).toBe(0); // カウントインの頭
    expect(s.segmentAt(3.1)).toBe(0); // 音楽の頭（1＋2秒）
    expect(s.segmentAt(7.05)).toBe(1);
    expect(s.segmentAt(11.05)).toBe(2); // 3つ目のカウントイン
    expect(s.segmentAt(13.05)).toBe(2);
    expect(s.positionAt(13.05)).toBeCloseTo(0.05 * 2 * TPQ, 3);
  });

  it('ふだんの再生（セグメントなし）は、ループの何回目か', () => {
    const s = new Schedule(BARS2, { bpm: 120, loop: { from: 0, to: 2 * BAR }, passes: 3 }, 0);
    all(s);
    expect(s.segmentAt(0)).toBe(0);
    expect(s.segmentAt(4.01)).toBe(1);
    expect(s.segmentAt(8.01)).toBe(2);
  });
});
