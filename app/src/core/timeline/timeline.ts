// 発音時刻の計算（POC-06の timeline.js を移植。設計文書§5）。
// 楽譜（正本）と設定から「いつ・どの高さを・どれだけ鳴らすか」を秒で出す。音は出さない「芯」の部品。
// 1回分（ループ範囲の頭からの相対時刻）の音とメトロノームを返す。
// 計算の規則は POC-06 の仕様§3 のまま（POCの時間計算1,989点を test/unit/core/timeline.test.ts で確かめる）。
import type { Meter } from '../model/tick';
import { TPQ, measureLength } from '../model/tick';
import type { Pitch, Score } from '../model/score';

const SWING_METERS = new Set<Meter>(['2/2', '2/4', '3/4', '4/4', '5/4', '7/4']);
const COMPOUND = new Set<Meter>(['6/8', '9/8', '12/8']);
const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 } as const;
/** ⑤ 前打音1つの長さ（秒） */
export const GRACE_SEC = 0.05;
/** §3.3 同じ高さが続くとき、前の音を15 ms手前で切る */
export const SAME_PITCH_GAP = 0.015;
/** アクセントは約＋4 dB */
export const VEL = { normal: 0.6, accent: 0.95 } as const;
const EPS = 1e-9;

/** ④ BPM・メトロノーム・カウントインの拍の単位（Tick） */
export function beatTicks(t: Meter): number {
  if (t === '2/2') return 2 * TPQ;
  if (COMPOUND.has(t)) return 1.5 * TPQ;
  if (t === '7/8') return TPQ / 2;
  const d = Number(t.split('/')[1]);
  return (TPQ * 4) / d;
}
export const swingable = (t: Meter) => SWING_METERS.has(t);
export const midiOf = (p: Pitch) => 12 * (p.octave + 1) + STEP[p.step] + p.alter;

/** テストで「わざと壊す」ための切り替え（POC-06の感度検査） */
export type Mutant = 'pickupFromStart' | 'swingTuplets' | 'retie' | 'graceBefore' | 'noReattack';

export interface TimelineSettings {
  bpm: number;
  /** 0.5＝Even … 0.75 */
  swing?: number;
  /** カウントインの小節数 0・1・2 */
  countIn?: number;
  /** ループ範囲（Tick）。nullなら全体 */
  loop?: { from: number; to: number } | null;
  /** ループのつなぎ目をまたいで「同じ高さの連続」を切るか。省略なら loop があるとき切る（P1：1回だけ鳴らす範囲指定と分けるため） */
  repeat?: boolean;
  /** テスト専用 */
  mutate?: readonly Mutant[];
}

export interface TimedNote {
  kind: 'note' | 'grace';
  id: string;
  /** タイでつながった片のid（音符のとき） */
  ids: string[];
  /** 前打音のとき、主音のid */
  main?: string;
  midi: number;
  time: number;
  dur: number;
  vel: number;
  end?: number;
  reattack?: boolean;
  tick?: number;
  endTick?: number;
}
export interface TimedClick {
  kind: 'click' | 'count';
  time: number;
  strong: boolean;
  tick?: number;
}
export interface Timeline {
  /** 四分音符1つの秒数 */
  qSec: number;
  unitQ: number;
  from: number;
  to: number;
  /** 1回分の長さ（秒） */
  passLen: number;
  /** カウントインのあと、音楽が始まる時刻（秒） */
  musicStart: number;
  countIn: TimedClick[];
  notes: TimedNote[];
  clicks: TimedClick[];
  swingBars: boolean[];
  meters: Meter[];
  total: number;
  /** Tick → 範囲の頭からの秒（スウィング込み）。P1：小節ごとに予定を作るときと、再生位置を戻すときに使う */
  secAt: (tick: number) => number;
}

interface BarInfo {
  at: number;
  len: number;
  time: Meter;
  full: number;
  pickup: boolean;
  offset: number;
  swing: boolean;
}

export function buildTimeline(score: Score, settings: TimelineSettings): Timeline {
  const mut = new Set(settings.mutate ?? []);
  const r = settings.swing ?? 0.5;
  // 弱起の拍は小節の終わりから数える（§3.1）
  const ms: BarInfo[] = score.measures.map((m, i) => {
    const full = measureLength(m.time);
    const pickup = !!m.pickup || (i === 0 && m.len < full);
    const offset = pickup && !mut.has('pickupFromStart') ? full - m.len : 0;
    return { at: m.at, len: m.len, time: m.time, full, pickup, offset, swing: r !== 0.5 && swingable(m.time) };
  });
  const last = ms[ms.length - 1]!;
  const total = last.at + last.len;
  const first = ms.find((m) => !m.pickup) ?? ms[0]!;
  const unitQ = beatTicks(first.time) / TPQ; // ⑧ フレーズ全体で固定
  const qSec = 60 / settings.bpm / unitQ;

  const measureAt = (tick: number) => {
    let lo = 0;
    for (let i = 0; i < ms.length; i++) if (ms[i]!.at <= tick + EPS) lo = i;
    return ms[lo]!;
  };
  // §3.2 スウィングの写像（Tick → Tick）
  function warp(tick: number) {
    const m = measureAt(tick);
    if (!m.swing) return tick;
    const p = tick - m.at + m.offset;
    const b = Math.floor(p / TPQ + EPS);
    const f = (p - b * TPQ) / TPQ;
    const g = f < 0.5 ? f * 2 * r : r + (f - 0.5) * 2 * (1 - r);
    return m.at - m.offset + (b + g) * TPQ;
  }
  // 連符の中はスウィングしない：連符の両端の間を直線で割る
  const spans = new Map<string, { s: number; e: number }>();
  for (const ev of score.events)
    if (ev.tuplet) {
      const s = spans.get(ev.tuplet.group);
      if (!s) spans.set(ev.tuplet.group, { s: ev.at, e: ev.at + ev.len });
      else s.e = ev.at + ev.len;
    }
  const spanList = mut.has('swingTuplets') ? [] : [...spans.values()];
  function sec(tick: number) {
    for (const sp of spanList)
      if (tick > sp.s + EPS && tick < sp.e - EPS) {
        const ws = warp(sp.s),
          we = warp(sp.e);
        return ((ws + ((tick - sp.s) / (sp.e - sp.s)) * (we - ws)) / TPQ) * qSec;
      }
    return (warp(tick) / TPQ) * qSec;
  }

  // §3.3 タイでつながった音は1つの音として鳴らす
  interface Group {
    id: string;
    ids: string[];
    midi: number;
    start: number;
    end: number;
    artic: string[];
    graces: { id: string; midi: number }[];
  }
  const groups: Group[] = [];
  let open: Group | null = null;
  for (const ev of score.events) {
    if (ev.rest || !ev.pitch) {
      open = null;
      continue;
    }
    const midi = midiOf(ev.pitch);
    if (open && ev.tie?.stop && open.midi === midi && !mut.has('retie')) {
      open.end = ev.at + ev.len;
      open.ids.push(ev.id);
      if (!ev.tie.start) open = null;
      continue;
    }
    const g: Group = {
      id: ev.id,
      ids: [ev.id],
      midi,
      start: ev.at,
      end: ev.at + ev.len,
      artic: ev.artic ?? [],
      graces: (ev.graces ?? []).map((x) => ({ id: x.id, midi: midiOf(x.pitch) })),
    };
    groups.push(g);
    open = ev.tie?.start ? g : null;
  }

  // §3.6 1回分の範囲
  const from = settings.loop ? settings.loop.from : ms[0]!.at;
  const to = settings.loop ? settings.loop.to : total;
  const T0 = sec(from);
  const passLen = sec(to) - T0;

  const notes: TimedNote[] = [];
  for (const g of groups) {
    if (!(g.start < to && g.end > from)) continue;
    const cs = Math.max(g.start, from),
      ce = Math.min(g.end, to);
    const reattack = g.start < from;
    if (reattack && mut.has('noReattack')) continue;
    const t0 = sec(cs) - T0,
      t1 = sec(ce) - T0;
    const written = t1 - t0;
    let mainAt = t0;
    if (!reattack && g.graces.length) {
      // §3.4
      const n = g.graces.length;
      const each = Math.min(GRACE_SEC, written / 2 / n);
      const base = mut.has('graceBefore') ? t0 - n * each : t0;
      g.graces.forEach((x, i) =>
        notes.push({ kind: 'grace', id: x.id, ids: [x.id], main: g.id, midi: x.midi, time: base + i * each, dur: each, vel: VEL.normal }),
      );
      if (!mut.has('graceBefore')) mainAt = t0 + n * each;
    }
    const stacc = g.artic.includes('staccato');
    const dur = stacc ? written / 2 : t1 - mainAt;
    notes.push({
      kind: 'note',
      id: g.id,
      ids: g.ids,
      midi: g.midi,
      time: mainAt,
      dur,
      end: t1,
      vel: g.artic.includes('accent') ? VEL.accent : VEL.normal,
      reattack,
      tick: cs,
      endTick: ce,
    });
  }
  notes.sort((a, b) => a.time - b.time);
  // 同じ高さの連続：前の音を次の音の15 ms手前で切る（ループのつなぎ目もまたぐ）
  for (let i = 0; i < notes.length; i++) {
    const a = notes[i]!;
    let nextTime: number | undefined = notes.slice(i + 1).find((b) => b.midi === a.midi && b.time > a.time + EPS)?.time;
    if (nextTime === undefined && (settings.repeat ?? !!settings.loop)) {
      const firstSame = notes.find((b) => b.midi === a.midi);
      if (firstSame) nextTime = firstSame.time + passLen;
    }
    if (nextTime !== undefined && nextTime <= a.time + a.dur + EPS) a.dur = Math.max(0.01, nextTime - SAME_PITCH_GAP - a.time);
  }

  // §3.5 メトロノーム（鳴らすかはプレーヤーが決める）
  const clicks: TimedClick[] = [];
  for (const m of ms) {
    const unit = beatTicks(m.time);
    for (let j = 0; j * unit < m.full; j++) {
      const tick = m.at - m.offset + j * unit;
      if (tick < m.at - EPS || tick >= m.at + m.len - EPS) continue;
      if (tick < from - EPS || tick >= to - EPS) continue;
      clicks.push({ kind: 'click', time: sec(tick) - T0, strong: j === 0, tick });
    }
  }

  // §3.5 カウントイン（最初の完全な小節の拍子）。弱起はカウントインの最後の小節の中から入る
  const countIn: TimedClick[] = [];
  const nBars = settings.countIn ?? 0;
  const ciUnit = beatTicks(first.time),
    perBar = Math.round(first.full / ciUnit);
  const ciLen = ((nBars * first.full) / TPQ) * qSec;
  for (let j = 0; j < nBars * perBar; j++)
    countIn.push({ kind: 'count', time: ((j * ciUnit) / TPQ) * qSec, strong: j % perBar === 0 });
  let musicStart = ciLen;
  if (nBars && ms[0]!.pickup && Math.abs(from - ms[0]!.at) < EPS) musicStart = ciLen - (sec(ms[0]!.at + ms[0]!.len) - T0);

  return {
    qSec,
    unitQ,
    from,
    to,
    passLen,
    musicStart,
    countIn,
    notes,
    clicks,
    swingBars: ms.map((m) => m.swing),
    meters: ms.map((m) => m.time),
    total,
    secAt: (tick: number) => sec(tick) - T0,
  };
}

export type ScheduledItem = (TimedNote | TimedClick) & { pass: number };

/** 最初の passes 回分を絶対時刻に並べる（テスト・オフライン描画用） */
export function flattenTimeline(
  tl: Timeline,
  { passes = 1, metronome = false, start = 0 }: { passes?: number; metronome?: boolean; start?: number } = {},
): ScheduledItem[] {
  const out: ScheduledItem[] = [];
  for (const c of tl.countIn) out.push({ ...c, time: start + c.time, pass: -1 });
  for (let k = 0; k < passes; k++) {
    const base = start + tl.musicStart + k * tl.passLen;
    for (const n of tl.notes) out.push({ ...n, time: base + n.time, pass: k });
    if (metronome) for (const c of tl.clicks) out.push({ ...c, time: base + c.time, pass: k });
  }
  return out.sort((a, b) => a.time - b.time);
}
