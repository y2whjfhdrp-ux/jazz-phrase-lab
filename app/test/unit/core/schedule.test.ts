// P1：小節ごとに予定を作る係（core/timeline/schedule.ts）を確かめる。
// ①設定を変えないときは、POC-06の時間計算（buildTimeline＋flattenTimeline、1,989点で照合済み）と同じ予定になる
// ②再生中の変更（BPM・Swing・メトロノーム）は次の小節の頭から、ループ区間は次の繰り返しから（判断点5）
// ③わざと壊した予定係（感度検査）を、②の検査で見つけられる
import { describe, expect, it } from 'vitest';
import { buildTimeline, flattenTimeline } from '../../../src/core/timeline/timeline';
import { Schedule, type PlanItem, type ScheduleMutant, type ScheduleOptions } from '../../../src/core/timeline/schedule';
import { TPQ } from '../../../src/core/model/tick';
import type { Score } from '../../../src/core/model/score';
import { Q, phrase } from './timeline-phrases';

const TOL = 1e-6;
const START = 1.25;
const all = (s: Schedule) => s.take(Infinity);
const notesOf = (items: PlanItem[]) => items.filter((i) => i.kind === 'note' || i.kind === 'grace');

/** 4/4、四分音符で C4 D4 E4 F4 を4小節（小節の頭がわかりやすい） */
const BARS4: Score = phrase(['4/4'], [
  ['C4 960', 'D4 960', 'E4 960', 'F4 960'],
  ['C4 960', 'D4 960', 'E4 960', 'F4 960'],
  ['C4 960', 'D4 960', 'E4 960', 'F4 960'],
  ['C4 960', 'D4 960', 'E4 960', 'F4 960'],
]);
/** 4/4、八分音符で8つ×2小節（スウィングが見える） */
const EIGHTHS: Score = phrase(['4/4'], [
  ['C4 480', 'D4 480', 'E4 480', 'F4 480', 'G4 480', 'A4 480', 'B4 480', 'C5 480'],
  ['C4 480', 'D4 480', 'E4 480', 'F4 480', 'G4 480', 'A4 480', 'B4 480', 'C5 480'],
]);
const BAR = 4 * TPQ;
/** Q01〜Q10のうち楽譜そのもの（Q06singleは拍子ごとの楽譜を足す。Q08loopsは区間の表なので外す） */
const SCORES: [string, Score][] = [
  ...Object.entries(Q).filter((e): e is [string, Score] => 'measures' in e[1]),
  ...Object.entries(Q.Q06single).map(([m, s]): [string, Score] => [`Q06 ${m}`, s]),
];

function same(a: PlanItem[], b: { kind: string; time: number; midi?: number; dur?: number; vel?: number; strong?: boolean }[], label: string) {
  const bad: string[] = [];
  if (a.length !== b.length) bad.push(`${label}: count ${a.length} != ${b.length}`);
  const key = (x: { kind: string; time: number; midi?: number }) => `${x.time.toFixed(6)}|${x.kind}|${x.midi ?? ''}`;
  const sa = [...a].sort((x, y) => key(x).localeCompare(key(y)) || x.time - y.time);
  const sb = [...b].sort((x, y) => key(x).localeCompare(key(y)) || x.time - y.time);
  sb.forEach((e, i) => {
    const it = sa[i];
    if (!it) return;
    if (it.kind !== e.kind) bad.push(`${label}[${i}] kind ${it.kind} != ${e.kind}`);
    if (Math.abs(it.time - e.time) > TOL) bad.push(`${label}[${i}] time ${it.time} != ${e.time}`);
    if (e.midi !== undefined && it.midi !== e.midi) bad.push(`${label}[${i}] midi ${it.midi} != ${e.midi}`);
    if (e.dur !== undefined && Math.abs((it.dur ?? 0) - e.dur) > TOL) bad.push(`${label}[${i}] dur ${it.dur} != ${e.dur}`);
    if (e.vel !== undefined && it.vel !== e.vel) bad.push(`${label}[${i}] vel ${it.vel} != ${e.vel}`);
    if (e.strong !== undefined && it.strong !== e.strong) bad.push(`${label}[${i}] strong`);
  });
  return bad;
}

describe('設定を変えないときは、POC-06の時間計算と同じ予定になる', () => {
  for (const [name, score] of SCORES)
    for (const bpm of [40, 120, 320])
      for (const swing of [null, 2 / 3])
        for (const countIn of [0, 1, 2] as const)
          it(`${name} BPM${bpm} swing${swing ?? 'Even'} カウントイン${countIn} 1回・メトロノームあり`, () => {
            const tl = buildTimeline(score, { bpm, swing: swing ?? 0.5, countIn });
            const want = flattenTimeline(tl, { passes: 1, metronome: true, start: START });
            const got = all(new Schedule(score, { bpm, swing, countIn, metronome: true }, START));
            expect(same(got, want, name)).toEqual([]);
          });

  it('ループ（全体）を3回：3回分が続けて並ぶ', () => {
    for (const [name, score] of SCORES) {
      const last = score.measures.at(-1)!;
      const loop = { from: score.measures[0]!.at, to: last.at + last.len };
      const tl = buildTimeline(score, { bpm: 150, swing: 0.6, countIn: 1, loop });
      const want = flattenTimeline(tl, { passes: 3, metronome: true, start: START });
      const got = all(new Schedule(score, { bpm: 150, swing: 0.6, countIn: 1, metronome: true, loop, passes: 3 }, START));
      expect(same(got, want, name)).toEqual([]);
    }
  });

  it('区間ループ（2小節目〜3小節目）を4回：区間の頭の音は鳴らし直す', () => {
    const loop = { from: BAR, to: 3 * BAR };
    const tl = buildTimeline(BARS4, { bpm: 120, countIn: 2, loop });
    const want = flattenTimeline(tl, { passes: 4, metronome: false, start: START });
    const got = all(new Schedule(BARS4, { bpm: 120, countIn: 2, loop, passes: 4 }, START));
    expect(same(got, want, 'range')).toEqual([]);
  });

  it('ループで回数を決めなければ、取り出すたびに先へ続く', () => {
    const s = new Schedule(BARS4, { bpm: 120, loop: { from: 0, to: BAR } }, 0);
    const items = s.take(100);
    expect(notesOf(items)).toHaveLength(4 * 50); // 1小節2秒 × 50回
    expect(s.finished).toBe(false);
  });

  it('from から始めると、最初の1回だけそこから。2回目からはループの頭から', () => {
    const loop = { from: 0, to: 2 * BAR };
    const s = new Schedule(BARS4, { bpm: 120, from: BAR + 2 * TPQ, loop, passes: 2 }, 0);
    const notes = notesOf(all(s));
    // 1回目：2小節目の3拍目から2つ（E4・F4）、2回目：頭から8つ
    expect(notes.map((n) => n.midi)).toEqual([64, 65, 60, 62, 64, 65, 60, 62, 64, 65]);
    expect(notes[0]!.time).toBeCloseTo(0, 6);
    expect(notes[2]!.time).toBeCloseTo(1, 6); // 2拍分（1秒）のあとループの頭
    expect(s.passes).toBe(2);
  });
});

// ── 再生中の変更 ──
type Check = (mut: ScheduleMutant[]) => string[];
const near = (a: number, b: number, label: string, out: string[]) => {
  if (Math.abs(a - b) > TOL) out.push(`${label}: ${a} != ${b}`);
};
const mk = (score: Score, o: ScheduleOptions, mut: ScheduleMutant[]) => new Schedule(score, { ...o, mutate: mut }, 0);

const checks: Record<string, Check> = {
  // BPMを1小節目の途中で120→60：1小節目は120のまま、2小節目の頭（2秒）から1拍1秒
  bpm(mut) {
    const out: string[] = [];
    const s = mk(BARS4, { bpm: 120 }, mut);
    const early = s.take(0.6); // 1小節目の途中まで
    s.update({ bpm: 60 });
    const notes = notesOf([...early, ...all(s)]);
    const want = [0, 0.5, 1, 1.5, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
    if (notes.length !== 16) out.push(`bpm count ${notes.length}`);
    notes.forEach((n, i) => near(n.time, want[i]!, `bpm note ${i}`, out));
    near(notes[4]!.dur!, 1, 'bpm dur', out);
    return out;
  },
  // Swingを1小節目の途中でEven→2:1：1小節目は等分、2小節目からスウィング
  swing(mut) {
    const out: string[] = [];
    const s = mk(EIGHTHS, { bpm: 60 }, mut);
    const early = s.take(0.1);
    s.update({ swing: 2 / 3 });
    const notes = notesOf([...early, ...all(s)]);
    for (let k = 0; k < 8; k++) near(notes[k]!.time, k * 0.5, `even ${k}`, out);
    for (let k = 0; k < 8; k++) near(notes[8 + k]!.time, 4 + Math.floor(k / 2) + (k % 2) * (2 / 3), `swing ${k}`, out);
    return out;
  },
  // メトロノームを途中でオン：2小節目の頭から鳴る
  metronome(mut) {
    const out: string[] = [];
    const s = mk(BARS4, { bpm: 120, metronome: false }, mut);
    const early = s.take(0.2);
    s.update({ metronome: true });
    const clicks = [...early, ...all(s)].filter((i) => i.kind === 'click');
    if (clicks.length !== 12) out.push(`clicks ${clicks.length} != 12`);
    near(clicks[0]?.time ?? -1, 2, 'first click', out);
    if (!clicks[0]?.strong) out.push('first click strong');
    return out;
  },
  // ループ区間を1回目の途中で変える：1回目は最後まで元の区間、2回目から新しい区間
  loop(mut) {
    const out: string[] = [];
    const s = mk(BARS4, { bpm: 120, loop: { from: 0, to: 2 * BAR }, passes: 3 }, mut);
    const early = s.take(0.6);
    s.update({ loop: { from: 2 * BAR, to: 3 * BAR } });
    const notes = notesOf([...early, ...all(s)]);
    // 1回目：8つ（0〜4秒）、2回目・3回目：3小節目の4つ
    if (notes.length !== 16) out.push(`loop count ${notes.length}`);
    near(notes[7]?.time ?? -1, 3.5, 'pass1 last', out);
    near(notes[8]?.time ?? -1, 4, 'pass2 head', out);
    near(notes[12]?.time ?? -1, 6, 'pass3 head', out);
    if (notes[8]?.tick !== 2 * BAR) out.push(`pass2 tick ${notes[8]?.tick}`);
    return out;
  },
  // 1回だけの再生の途中でループを入れる：今の回の後、区間を繰り返す
  loopOn(mut) {
    const out: string[] = [];
    const s = mk(BARS4, { bpm: 120, passes: 3 }, mut);
    const early = s.take(0.6);
    s.update({ loop: { from: BAR, to: 2 * BAR } });
    const notes = notesOf([...early, ...all(s)]);
    if (notes.length !== 16 + 4 + 4) out.push(`loopOn count ${notes.length}`);
    near(notes.at(-1)?.time ?? -1, 11.5, 'loopOn last', out);
    return out;
  },
  // ループを途中で切る：今の回の終わりで止まる
  loopOff(mut) {
    const out: string[] = [];
    const s = mk(BARS4, { bpm: 120, loop: { from: 0, to: BAR } }, mut);
    s.take(2.5); // 2回目の途中
    s.update({ loop: null });
    s.take(Infinity);
    if (!s.finished) out.push('not finished');
    if (s.passes !== 2) out.push(`passes ${s.passes}`);
    return out;
  },
};

describe('再生中の変更は次の小節の頭から（ループ区間は次の繰り返しから）', () => {
  for (const [name, check] of Object.entries(checks)) it(name, () => expect(check([])).toEqual([]));
});

describe('感度：わざと壊した予定係を見つける', () => {
  const mutants: [ScheduleMutant, string[]][] = [
    ['applyNow', ['bpm', 'swing', 'metronome']],
    ['loopNow', ['loop']],
    ['barDrift', ['bpm']],
  ];
  for (const [m, names] of mutants)
    it(m, () => {
      for (const n of names) expect(checks[n]!([m]).length, `${m} を ${n} で見つける`).toBeGreaterThan(0);
    });
});

describe('再生位置（Tick）', () => {
  it('音の鳴り始めの時刻では、その音の位置を返す（スウィング込み）', () => {
    const s = new Schedule(EIGHTHS, { bpm: 90, swing: 0.67, countIn: 1 }, 2);
    const notes = notesOf(all(s));
    for (const n of notes) expect(s.positionAt(n.time + 1e-9)).toBeCloseTo(n.tick!, 3);
  });
  it('カウントインの間は頭の位置、終わった後は null', () => {
    const s = new Schedule(BARS4, { bpm: 120, countIn: 1 }, 0);
    all(s);
    expect(s.positionAt(0.5)).toBe(0);
    expect(s.positionAt(2 + 8)).toBeNull();
  });
  it('BPMを変えた後も、小節の頭で小節の頭を返す', () => {
    const s = new Schedule(BARS4, { bpm: 120 }, 0);
    s.take(0.6);
    s.update({ bpm: 60 });
    all(s);
    expect(s.positionAt(2)).toBeCloseTo(BAR, 3);
    expect(s.positionAt(6)).toBeCloseTo(2 * BAR, 3);
  });
});

describe('拍の頭の印（音色の強弱の揺れに使う）', () => {
  it('四分音符はすべて拍の頭、八分の裏は拍の頭でない', () => {
    expect(notesOf(all(new Schedule(BARS4, { bpm: 120 }, 0))).every((n) => n.onBeat)).toBe(true);
    const e = notesOf(all(new Schedule(EIGHTHS, { bpm: 120 }, 0)));
    expect(e.map((n) => n.onBeat)).toEqual(Array.from({ length: 16 }, (_, i) => i % 2 === 0));
  });
});

describe('終わり', () => {
  it('1回だけなら、最後の音を出したら finished、end は最後の音の終わり', () => {
    const s = new Schedule(BARS4, { bpm: 120 }, 1);
    const items = all(s);
    expect(s.finished).toBe(true);
    const lastEnd = Math.max(...items.map((i) => i.time + (i.dur ?? 0)));
    expect(s.end).toBeCloseTo(lastEnd, 6);
    expect(s.passes).toBe(1);
  });
});
