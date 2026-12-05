// タッチ入力（C1）の「画面に頼らない」部分。POC-03 v0.4で合格した方式（設計文書§3.2）。
//
//   五線に指を置く → 拡大鏡を出す（touch-loupe.ts）
//   0.25秒より前に離す → その位置・高さで確定
//   0.25秒動かさない → 調整モード：上下15pxで音高1段、左右30pxで位置1つ（同じ小節の中）。離すと確定
//   10px以上動く → スクロールなので入力しない。スクロールが止まってから0.3秒のタップも入力しない
//   2本目の指が来る → やめる（2本指の拡大で音が入らないように）
//
// 指の位置 → 「どの時間・どの高さか（Spot）」は、描画部品の対応表（render/hit.ts）で引く。
// ここは数と規則だけ。DOMのイベント・拡大鏡の表示は touch-input.ts。
import type { Command } from '../core/edit/commands';
import { keyAlter } from '../core/model/key';
import type { Pitch, Score } from '../core/model/score';
import { WRITABLE } from '../core/model/tick';
import { locate, pitchAt, rowAt } from '../render/hit';
import type { HitMap } from '../render/types';
import { fifthsAt } from './pitch';
import { pitchName } from './piano';
import { TOUCH, type InputContext } from './types';

/** 五線の範囲：第5線を0、半間（線と間）ごとに1。加線3本の外の間まで（POC-03と同じ） */
export const POS_MIN = -7;
export const POS_MAX = 15;

/** 指の下の「入れる場所」 */
export interface Spot {
  /** 入れる位置（Tick） */
  at: number;
  /** 小節の番号（0から） */
  measure: number;
  /** 段の番号（0から） */
  row: number;
  /** 五線の上の高さ：第5線が0、下へ半間ごとに+1 */
  pos: number;
  /** 五線から離れすぎ（加線3本の外） */
  outside: boolean;
  /** この小節で選べる位置（調整モードの左右の移動先。小さい順） */
  ticks: number[];
}

/** その位置が入っている小節の番号 */
export function measureAt(score: Score, at: number): number {
  const i = score.measures.findIndex((m) => at >= m.at && at < m.at + m.len);
  return i >= 0 ? i : score.measures.length - 1;
}

/**
 * 小節の中で、指で選べる位置（POC-03と同じ）。
 * 上書き：その小節で始まる音の頭＋今の音価のます目（付点はその半分の細かさ、4分より粗くしない）
 * 挿入：音の頭だけ（最後の小節は終わりも）
 * どちらも、入力カーソルの位置（次に入れる所）は選べる（休符のあと裏拍から2分音符、のように続けて入れられるように）
 */
export function candidateTicks(
  score: Score,
  measure: number,
  duration: number,
  mode: 'overwrite' | 'insert',
  cursor?: number,
): number[] {
  const m = score.measures[measure];
  if (!m) return [];
  const own = score.events.filter((e) => e.at >= m.at && e.at < m.at + m.len).map((e) => e.at);
  const set = new Set(own);
  if (cursor !== undefined && cursor >= m.at && cursor < m.at + m.len) set.add(cursor);
  if (mode === 'insert') {
    if (measure === score.measures.length - 1) set.add(m.at + m.len);
  } else {
    const w = WRITABLE.find((x) => x.len === duration);
    const base = w?.dots ? (duration * 2) / 3 : duration;
    const grid = Math.min(w?.dots ? base / 2 : base, 960);
    for (let t = m.at; t < m.at + m.len; t += grid) set.add(t);
  }
  return [...set].sort((a, b) => a - b);
}

/** 小節の右端（SVGの左上が0,0のCSSピクセル）。描いた五線（data-measure）から読む */
export interface MeasureFrame {
  measure: number;
  right: number;
}

/**
 * 位置tの、指で触る横の位置（符頭のまん中あたり）と段。
 * 音の頭は対応表の列そのもの。音の途中は、前後の音の頭（小節の終わりは右端）の間を比例で割る。
 * 全休符だけの小節は、対応表の列が小節のまん中（全休符の位置）なので、右端と全休符から小節の幅を割り出して均等に並べる。
 */
export function tickX(hits: HitMap, t: number, score?: Score, frames?: MeasureFrame[]): { x: number; row: number } {
  const plain = () => {
    const { x, row } = locate(hits, t);
    const gap = hits.rows[row]?.lineGap ?? 10;
    // locate はカーソル用に10px左を返すので戻し、符頭の幅の半分くらい右へ
    return { x: x + 10 + gap * 0.6, row };
  };
  if (!score || !frames?.length) return plain();
  const mi = measureAt(score, t);
  const m = score.measures[mi]!;
  const frame = frames.find((f) => f.measure === mi);
  const rowIndex = hits.rows.findIndex((r) => r.measures.includes(mi));
  const row = hits.rows[rowIndex];
  if (!frame || !row) return plain();
  const gap = row.lineGap;
  const head = gap * 0.6;
  const end = frame.right - gap * 1.2;
  const inM = score.events.filter((e) => e.at >= m.at && e.at < m.at + m.len);
  if (inM.length === 1 && inM[0]!.measureRest) {
    const rest = hits.notes.find((n) => n.id === inM[0]!.id);
    const c = rest ? rest.x + rest.w / 2 : (row.x0 + end) / 2;
    const left = 2 * c - end;
    return { x: left + head + ((end - left) * (t - m.at)) / m.len, row: rowIndex };
  }
  // 小節の中の音の頭（列）と、小節の終わり
  const anchors: { at: number; x: number }[] = [];
  for (const e of inM) {
    const col = hits.columns.find((c) => c.at === e.at && c.row === rowIndex);
    if (col) anchors.push({ at: e.at, x: col.x + head });
  }
  anchors.push({ at: m.at + m.len, x: end + head });
  if (t <= anchors[0]!.at) return { x: anchors[0]!.x, row: rowIndex };
  for (let i = 1; i < anchors.length; i++) {
    const a = anchors[i - 1]!;
    const b = anchors[i]!;
    if (t <= b.at) return { x: a.x + ((b.x - a.x) * (t - a.at)) / (b.at - a.at), row: rowIndex };
  }
  return { x: anchors.at(-1)!.x, row: rowIndex };
}

/** 高さposの、画面のy */
export function posY(hits: HitMap, row: number, pos: number): number {
  const r = hits.rows[row]!;
  return r.topLineY + (pos * r.lineGap) / 2;
}

/** 画面の点（SVGの左上が0,0のCSSピクセル）→ 入れる場所。段がなければ undefined */
export function spotAt(
  hits: HitMap,
  score: Score,
  x: number,
  y: number,
  duration: number,
  mode: 'overwrite' | 'insert',
  frames?: MeasureFrame[],
  cursor?: number,
): Spot | undefined {
  const row = rowAt(hits, y);
  const r = row === undefined ? undefined : hits.rows[row];
  if (row === undefined || !r) return undefined;
  const pos = Math.round((y - r.topLineY) / (r.lineGap / 2));
  let best: { at: number; measure: number; d: number } | undefined;
  for (const measure of r.measures) {
    for (const t of candidateTicks(score, measure, duration, mode, cursor)) {
      const p = tickX(hits, t, score, frames);
      if (p.row !== row) continue;
      const d = Math.abs(p.x - x);
      if (!best || d < best.d) best = { at: t, measure, d };
    }
  }
  if (!best) return undefined;
  return {
    at: best.at,
    measure: best.measure,
    row,
    pos,
    outside: pos < POS_MIN || pos > POS_MAX,
    ticks: candidateTicks(score, best.measure, duration, mode, cursor),
  };
}

/** 高さposの音（調号の♯♭を付ける） */
export function spotPitch(hits: HitMap, score: Score, spot: Spot): Pitch {
  const r = hits.rows[spot.row]!;
  const { step, octave } = pitchAt(r, posY(hits, spot.row, spot.pos), score.clef);
  return { step, alter: keyAlter(fifthsAt(score, spot.at), step), octave: Math.max(0, Math.min(9, octave)) };
}

/** 確定したときのコマンド（休符を選んでいれば休符） */
export function spotCommand(hits: HitMap, ctx: InputContext, spot: Spot): Command | undefined {
  if (spot.outside) return undefined;
  const score = ctx.score();
  return {
    type: 'note.enter',
    at: spot.at,
    len: ctx.duration(),
    pitch: ctx.rest?.() ? null : spotPitch(hits, score, spot),
    mode: ctx.mode(),
  };
}

/** 拡大鏡に出す文字：音名と「2小節 3拍」 */
export function describeSpot(hits: HitMap, score: Score, spot: Spot, rest = false): { name: string; where: string } {
  const m = score.measures[spot.measure]!;
  // 弱起があれば、弱起の小節を0小節と数える（MuseScoreと同じ）
  const number = spot.measure + (score.measures[0]?.pickup ? 0 : 1);
  const beatLen = 3840 / Number(m.time.split('/')[1]);
  const beat = (spot.at - m.at) / beatLen + 1;
  const beatText = Number.isInteger(beat) ? String(beat) : beat.toFixed(2).replace(/0+$/, '');
  const where = spot.at >= m.at + m.len ? `${number}小節の終わり` : `${number}小節 ${beatText}拍`;
  if (spot.outside) return { name: '範囲外', where: '加線3本まで' };
  return { name: rest ? '休符' : pitchName(spotPitch(hits, score, spot)), where };
}

// ---- 指の動きの判定（時間は呼ぶ側から渡す。テストでは好きな時刻を渡せる） ----

export type GestureResult =
  /** 何もしない */
  | { kind: 'none' }
  /** 入れる場所が変わった（拡大鏡を描き直す）。調整モードで高さが変わったら pitchChanged */
  | { kind: 'show'; spot: Spot; adjusting: boolean; pitchChanged?: boolean }
  /** やめた（拡大鏡を消す） */
  | { kind: 'cancel'; reason: 'moved' | 'scroll' | 'multi' | 'pointercancel' | 'quiet' }
  /** 確定 */
  | { kind: 'commit'; spot: Spot; adjusted: boolean; holdMs: number };

interface Active {
  id: number;
  x: number;
  y: number;
  t: number;
  lastX: number;
  lastY: number;
  spot: Spot;
  adjust?: { x: number; y: number; pos: number; index: number };
}

export class TouchGesture {
  private active: Active | undefined;
  private lastScrollAt = -Infinity;
  constructor(private readonly n: typeof TOUCH = TOUCH) {}

  get adjusting(): boolean {
    return !!this.active?.adjust;
  }
  get busy(): boolean {
    return !!this.active;
  }

  /** 指（またはマウス）を置いた。spotは置いた所の場所（五線がなければ undefined） */
  down(id: number, x: number, y: number, t: number, spot: Spot | undefined): GestureResult {
    if (this.active) {
      this.active = undefined;
      return { kind: 'cancel', reason: 'multi' };
    }
    // 慣性で動いている譜面を止めたタップ（POC-03の課題63）
    if (t - this.lastScrollAt < this.n.afterScrollMs) return { kind: 'cancel', reason: 'quiet' };
    if (!spot) return { kind: 'none' };
    this.active = { id, x, y, t, lastX: x, lastY: y, spot };
    return { kind: 'show', spot, adjusting: false };
  }

  /** 置いてから tapMs たったら呼ぶ（呼ぶ側のタイマー）。調整モードに入る */
  hold(): GestureResult {
    const a = this.active;
    if (!a || a.adjust) return { kind: 'none' };
    a.adjust = { x: a.lastX, y: a.lastY, pos: a.spot.pos, index: Math.max(0, a.spot.ticks.indexOf(a.spot.at)) };
    return { kind: 'show', spot: a.spot, adjusting: true };
  }

  move(id: number, x: number, y: number): GestureResult {
    const a = this.active;
    if (!a || a.id !== id) return { kind: 'none' };
    a.lastX = x;
    a.lastY = y;
    if (a.adjust) {
      const pos = clamp(a.adjust.pos + Math.round((y - a.adjust.y) / this.n.pitchStepPx), POS_MIN, POS_MAX);
      const i = clamp(a.adjust.index + Math.round((x - a.adjust.x) / this.n.posStepPx), 0, a.spot.ticks.length - 1);
      const at = a.spot.ticks[i] ?? a.spot.at;
      if (pos === a.spot.pos && at === a.spot.at) return { kind: 'none' };
      const pitchChanged = pos !== a.spot.pos;
      a.spot = { ...a.spot, pos, at, outside: false };
      return { kind: 'show', spot: a.spot, adjusting: true, pitchChanged };
    }
    if (Math.hypot(x - a.x, y - a.y) > this.n.scrollPx) {
      this.active = undefined;
      return { kind: 'cancel', reason: 'moved' };
    }
    return { kind: 'none' };
  }

  up(id: number, t: number): GestureResult {
    const a = this.active;
    if (!a || a.id !== id) return { kind: 'none' };
    this.active = undefined;
    return { kind: 'commit', spot: a.spot, adjusted: !!a.adjust, holdMs: t - a.t };
  }

  /** 楽譜（または画面）がスクロールした */
  scroll(t: number): GestureResult {
    this.lastScrollAt = t;
    // 調整モード中は画面を止めているので、スクロールは来ない。来たら（ブラウザーが動かした）やめる
    if (!this.active) return { kind: 'none' };
    this.active = undefined;
    return { kind: 'cancel', reason: 'scroll' };
  }

  cancel(id?: number): GestureResult {
    if (!this.active || (id !== undefined && this.active.id !== id)) return { kind: 'none' };
    this.active = undefined;
    return { kind: 'cancel', reason: 'pointercancel' };
  }
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
