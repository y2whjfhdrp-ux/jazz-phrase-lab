// 時間計算（core/timeline）を、POC-06の段階Aと同じ期待値で確かめる（POC-06 test/timeline.test.mjs の移植）。
// 合格：POCと同じ1,989点が誤差0.01 ms以内で一致し、わざと壊した5種類（感度検査）をすべて見つける。
import { describe, expect, it } from 'vitest';
import { checkScore } from '../../../src/core/model/check';
import {
  SAME_PITCH_GAP, VEL, buildTimeline, flattenTimeline, type Mutant, type TimedClick, type TimedNote,
} from '../../../src/core/timeline/timeline';
import { METERS, Q } from './timeline-phrases';

const BPMS = [40, 120, 180, 240, 320];
const SWINGS = [0.5, 0.6, 2 / 3, 0.75];
const TOL = 1e-5; // 0.01 ms
let points = 0;

const NAMES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 } as Record<string, number>;
const midi = (s: string) => {
  const m = /^([A-G])(#|b)?(\d)$/.exec(s)!;
  return 12 * (+m[3]! + 1) + NAMES[m[1]!]! + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
};
interface Exp { midi?: number; time: number; dur?: number; vel?: number; strong?: boolean }

function compare(items: readonly (TimedNote | TimedClick)[], expected: Exp[], label: string): string[] {
  const bad: string[] = [];
  if (items.length !== expected.length) bad.push(`${label}: count ${items.length} != ${expected.length}`);
  expected.forEach((e, i) => {
    const it = items[i] as { midi?: number; time: number; dur?: number; vel?: number; strong?: boolean } | undefined;
    if (!it) return;
    points++;
    if (e.midi !== undefined && it.midi !== e.midi) bad.push(`${label}[${i}] midi ${it.midi} != ${e.midi}`);
    if (Math.abs(it.time! - e.time) > TOL) bad.push(`${label}[${i}] time ${it.time!.toFixed(6)} != ${e.time.toFixed(6)}`);
    if (e.dur !== undefined && Math.abs(it.dur! - e.dur) > TOL) bad.push(`${label}[${i}] dur ${it.dur!.toFixed(6)} != ${e.dur.toFixed(6)}`);
    if (e.vel !== undefined && Math.abs(it.vel! - e.vel) > TOL) bad.push(`${label}[${i}] vel ${it.vel} != ${e.vel}`);
    if (e.strong !== undefined && it.strong !== e.strong) bad.push(`${label}[${i}] strong ${it.strong} != ${e.strong}`);
  });
  return bad;
}
type Row = [string, number, number?, Partial<Exp>?];
const rows = (list: Row[], q: number): Exp[] =>
  list.map(([n, t, d, extra]) => ({ midi: midi(n), time: t * q, ...(d !== undefined ? { dur: d * q } : {}), ...(extra ?? {}) }));

const checks: Record<string, (mutate: Mutant[]) => string[]> = {
  // Q01：BPM 5通り × スウィング 4通り
  Q01(mutate) {
    const bad: string[] = [];
    const pitches = 'D4 F4 A4 C5 B4 G4 F4 D4 G3 B3 D4 F4 E4 C4 D4 B3'.split(' ');
    for (const bpm of BPMS)
      for (const r of SWINGS) {
        const q = 60 / bpm;
        const tl = buildTimeline(Q.Q01, { bpm, swing: r, mutate });
        const exp: Exp[] = pitches.map((p, k) => ({ midi: midi(p), time: q * (Math.floor(k / 2) + (k % 2) * r), dur: q * (k % 2 ? 1 - r : r) }));
        exp.push({ midi: midi('C4'), time: 8 * q, dur: 4 * q });
        bad.push(...compare(tl.notes, exp, `Q01 ${bpm}/${r.toFixed(3)}`));
        if (Math.abs(tl.passLen - 12 * q) > TOL) bad.push(`Q01 passLen ${tl.passLen}`);
      }
    return bad;
  },
  Q02(mutate) {
    const tl = buildTimeline(Q.Q02, { bpm: 120, swing: 2 / 3, mutate });
    return compare(tl.notes, rows([
      ['C4', 0, 1 / 3], ['D4', 1 / 3, 1 / 3], ['E4', 2 / 3, 1 / 6], ['F4', 5 / 6, 1 / 6],
      ['G4', 1, 5 / 6], ['A4', 1 + 5 / 6, 1 / 6], ['B4', 2 + 2 / 3, 1], ['C5', 3 + 2 / 3, 1 / 3], ['A4', 4, 4]], 0.5), 'Q02');
  },
  // 連符は均等のまま、普通の8分はスウィング
  Q03(mutate) {
    const tl = buildTimeline(Q.Q03, { bpm: 100, swing: 0.75, mutate });
    return compare(tl.notes, rows([
      ['E4', 0, 2 / 3], ['F4', 2 / 3, 2 / 3], ['G4', 4 / 3, 2 / 3], ['A4', 2, 1 / 3], ['G4', 7 / 3, 1 / 3], ['F4', 8 / 3, 1 / 3],
      ['E4', 3, 0.75], ['D4', 3.75, 0.25], ['C4', 4, 4]], 0.6), 'Q03');
  },
  // 3つのタイは1回だけ鳴る。同じG4の連続は15 ms手前で切って弾き直す
  Q04(mutate) {
    const q = 0.5, g = SAME_PITCH_GAP;
    const tl = buildTimeline(Q.Q04, { bpm: 120, swing: 0.5, mutate });
    const exp = rows([['C4', 0, 1], ['E4', 1, 1], ['G4', 2], ['G4', 5.5, 0.5], ['A4', 6, 1], ['B4', 7, 1], ['C5', 8, 4]], q);
    exp[2]!.dur = 3.5 * q - g;
    return compare(tl.notes, exp, 'Q04');
  },
  // 前打音（120と240）
  Q05(mutate) {
    const bad: string[] = [];
    for (const bpm of [120, 240]) {
      const q = 60 / bpm, G = 0.05;
      const tl = buildTimeline(Q.Q05, { bpm, swing: 0.5, mutate });
      const b16 = 0.25 * q, each = Math.min(G, b16 / 2);
      const e3 = Math.min(G, q / 2 / 3);
      const exp: Exp[] = [
        { midi: midi('D4'), time: 0, dur: Math.min(G, q / 2) }, { midi: midi('C4'), time: Math.min(G, q / 2), dur: q - Math.min(G, q / 2) },
        { midi: midi('F4'), time: q, dur: e3 }, { midi: midi('G4'), time: q + e3, dur: e3 }, { midi: midi('A4'), time: q + 2 * e3, dur: e3 },
        { midi: midi('E4'), time: q + 3 * e3, dur: q - 3 * e3 },
        { midi: midi('C5'), time: 2 * q, dur: each }, { midi: midi('B4'), time: 2 * q + each, dur: b16 - each },
        { midi: midi('A4'), time: 2.25 * q, dur: 0.25 * q }, { midi: midi('G4'), time: 2.5 * q, dur: 0.5 * q },
        { midi: midi('F4'), time: 3 * q, dur: q }, { midi: midi('E4'), time: 4 * q, dur: 4 * q }];
      bad.push(...compare(tl.notes, exp, `Q05 ${bpm}`));
    }
    return bad;
  },
  // 拍の単位・単純拍子だけスウィング・小節ごとのクリック・最初の小節で四分の速さを固定
  Q06(mutate) {
    const bad: string[] = [];
    const unitQ: Record<string, number> = { '2/2': 2, '6/8': 1.5, '9/8': 1.5, '12/8': 1.5, '7/8': 0.5 };
    const clicksPerBar: Record<string, number> = { '2/2': 2, '2/4': 2, '3/4': 3, '4/4': 4, '5/4': 5, '7/4': 7, '6/8': 2, '7/8': 7, '9/8': 3, '12/8': 4 };
    const swung = new Set(['2/2', '2/4', '3/4', '4/4', '5/4', '7/4']);
    const r = 2 / 3;
    for (const m of METERS) {
      const tl = buildTimeline(Q.Q06single[m], { bpm: 120, swing: r, countIn: 1, mutate });
      const q = 60 / 120 / (unitQ[m] ?? 1);
      if (Math.abs(tl.qSec - q) > TOL) bad.push(`Q06 ${m} qSec ${tl.qSec} != ${q}`);
      const n = tl.notes.length;
      const exp = Array.from({ length: n }, (_, k) => ({ time: q * (Math.floor(k / 2) + (k % 2) * (swung.has(m) ? r : 0.5)) }));
      bad.push(...compare(tl.notes, exp, `Q06 ${m}`));
      const unitSec = q * (unitQ[m] ?? 1);
      bad.push(...compare(tl.clicks, Array.from({ length: clicksPerBar[m]! }, (_, j) => ({ time: j * unitSec, strong: j === 0 })), `Q06 clicks ${m}`));
      bad.push(...compare(tl.countIn, Array.from({ length: clicksPerBar[m]! }, (_, j) => ({ time: j * unitSec, strong: j === 0 })), `Q06 count-in ${m}`));
    }
    const tl = buildTimeline(Q.Q06, { bpm: 120, swing: 0.5, mutate });
    const q = 0.25;
    let at = 0;
    const exp: Exp[] = [];
    for (const m of METERS) {
      const [a, b] = m.split('/').map(Number) as [number, number];
      for (let k = 0; k < (a * 8) / b; k++) exp.push({ time: (at + k * 0.5) * q });
      at += (a * 4) / b;
    }
    bad.push(...compare(tl.notes, exp, 'Q06 all'));
    if (JSON.stringify(tl.swingBars) !== JSON.stringify(METERS.map(() => false))) bad.push('Q06 swingBars with Even must be all false');
    const tlS = buildTimeline(Q.Q06, { bpm: 120, swing: r, mutate });
    if (JSON.stringify(tlS.swingBars) !== JSON.stringify(METERS.map((m) => swung.has(m)))) bad.push('Q06 swingBars ' + tlS.swingBars);
    return bad;
  },
  // 8分の弱起：拍は小節の終わりから数え、カウントインの最後の小節の中から入る
  Q07(mutate) {
    const bad: string[] = [];
    for (const [ci, r] of [[0, 0.5], [1, 0.5], [1, 2 / 3], [2, 2 / 3]] as const) {
      const q = 0.5;
      const tl = buildTimeline(Q.Q07, { bpm: 120, swing: r, countIn: ci, mutate });
      const pick = (1 - r) * q;
      const start = ci ? ci * 4 * q - pick : 0;
      const exp: Exp[] = [{ midi: midi('G4'), time: 0, dur: pick }];
      'C5 B4 A4 G4'.split(' ').forEach((p, k) => exp.push({ midi: midi(p), time: pick + q * (Math.floor(k / 2) + (k % 2) * r) }));
      exp.push({ midi: midi('F4'), time: pick + 2 * q }, { midi: midi('E4'), time: pick + 3 * q }, { midi: midi('C4'), time: pick + 4 * q });
      bad.push(...compare(tl.notes, exp, `Q07 ci${ci} r${r.toFixed(2)}`));
      if (Math.abs(tl.musicStart - start) > TOL) bad.push(`Q07 ci${ci} musicStart ${tl.musicStart} != ${start}`);
      if (tl.countIn.length !== ci * 4) bad.push(`Q07 count-in clicks ${tl.countIn.length}`);
      if (tl.clicks.length !== 8 || Math.abs(tl.clicks[0]!.time - pick) > TOL) bad.push(`Q07 clicks ${tl.clicks.length} first ${tl.clicks[0]?.time}`);
    }
    return bad;
  },
  // ループ範囲
  Q08(mutate) {
    const bad: string[] = [], q = 0.5;
    const L1 = buildTimeline(Q.Q08, { bpm: 120, swing: 0.5, loop: Q.Q08loops.L1, mutate });
    bad.push(...compare(L1.notes, rows([['G4', 0, 2], ['F4', 2, 1], ['E4', 3, 1], ['D4', 4, 2], ['C4', 6, 2]], q), 'Q08 L1'));
    if (Math.abs(L1.passLen - 8 * q) > TOL) bad.push('Q08 L1 passLen ' + L1.passLen);
    if (!L1.notes[0]?.reattack) bad.push('Q08 L1 first note must be a re-attack');
    const L2 = buildTimeline(Q.Q08, { bpm: 120, swing: 0.5, loop: Q.Q08loops.L2, mutate });
    bad.push(...compare(L2.notes, rows([['G4', 0, 3.5], ['F4', 3.5, 1], ['E4', 4.5, 0.5]], q), 'Q08 L2'));
    if (Math.abs(L2.passLen - 5 * q) > TOL) bad.push('Q08 L2 passLen ' + L2.passLen);
    const L3 = buildTimeline(Q.Q08, { bpm: 120, swing: 0.5, loop: Q.Q08loops.L3, mutate });
    bad.push(...compare(L3.notes, rows([['A4', 0, 1], ['G4', 1, 5], ['F4', 6, 1], ['E4', 7, 1]], q), 'Q08 L3'));
    const flat = flattenTimeline(L1, { passes: 3 }).filter((x) => x.kind === 'note') as TimedNote[];
    const exp: Exp[] = [];
    for (let k = 0; k < 3; k++)
      for (const [n, t] of [['G4', 0], ['F4', 2], ['E4', 3], ['D4', 4], ['C4', 6]] as const) exp.push({ midi: midi(n), time: (8 * k + t) * q });
    bad.push(...compare(flat, exp, 'Q08 L1 x3'));
    const full = buildTimeline(Q.Q08, { bpm: 120, swing: 0.5, mutate });
    bad.push(...compare(full.notes, rows([['C4', 0, 1], ['D4', 1, 1], ['E4', 2, 1], ['F4', 3, 1], ['A4', 4, 1], ['G4', 5, 5], ['F4', 10, 1], ['E4', 11, 1], ['D4', 12, 2], ['C4', 14, 2]], q), 'Q08 full'));
    return bad;
  },
  Q09(mutate) {
    const tl = buildTimeline(Q.Q09, { bpm: 120, swing: 0.5, mutate });
    return compare(tl.notes, rows([['C4', 0, 0.5, { vel: VEL.normal }], ['D4', 1, 1, { vel: VEL.accent }], ['E4', 2, 1, { vel: VEL.normal }], ['F4', 3, 1, { vel: VEL.normal }], ['G4', 4, 4, { vel: VEL.normal }]], 0.5), 'Q09');
  },
  // 120で5分以上ループ：k回目はちょうど32k秒から
  Q10(mutate) {
    const tl = buildTimeline(Q.Q10, { bpm: 120, swing: 2 / 3, loop: { from: 0, to: 16 * 3840 }, mutate });
    const bad: string[] = [];
    if (Math.abs(tl.passLen - 32) > TOL) bad.push('Q10 passLen ' + tl.passLen);
    const flat = flattenTimeline(tl, { passes: 10 }).filter((x) => x.kind === 'note');
    if (flat.length !== 1280) bad.push('Q10 notes ' + flat.length);
    flat.forEach((n, i) => {
      points++;
      const k = i % 8, bar = Math.floor(i / 8);
      const t = bar * 2 + 0.5 * (Math.floor(k / 2) + ((k % 2) * 2) / 3);
      if (Math.abs(n.time - t) > TOL) bad.push(`Q10[${i}] ${n.time} != ${t}`);
    });
    return bad.slice(0, 5);
  },
};

const MUTANTS: Record<Mutant, string> = { swingTuplets: 'Q03', retie: 'Q04', pickupFromStart: 'Q07', graceBefore: 'Q05', noReattack: 'Q08' };

describe('時間計算（POC-06の段階Aと同じ期待値）', () => {
  it('検証フレーズは楽譜の約束を守っている', () => {
    const all = [Q.Q01, Q.Q02, Q.Q03, Q.Q04, Q.Q05, Q.Q06, Q.Q07, Q.Q08, Q.Q09, Q.Q10, ...Object.values(Q.Q06single)];
    for (const s of all) expect(checkScore(s)).toEqual([]);
  });
  for (const [name, fn] of Object.entries(checks)) it(name, () => expect(fn([])).toEqual([]));
  it('合わせて1,989点を確かめた（POC-06と同じ数）', () => {
    // 各 it の順番に依存しないよう、ここで数え直す
    points = 0;
    for (const fn of Object.values(checks)) fn([]);
    expect(points).toBe(1989);
  });
  it('わざと壊した5種類を、それぞれ見つける（感度検査）', () => {
    for (const [m, expectIn] of Object.entries(MUTANTS)) {
      const failing = Object.entries(checks).filter(([, fn]) => fn([m as Mutant]).length > 0).map(([k]) => k);
      expect(failing, m).toContain(expectIn);
    }
  });
});
