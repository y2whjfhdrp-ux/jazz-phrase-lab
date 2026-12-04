// C1 タッチ入力：画面に頼らない部分（場所の割り出し・指の動きの判定）
import { describe, expect, it } from 'vitest';
import { newScore } from '../../../src/core/model/new-score';
import type { Score } from '../../../src/core/model/score';
import {
  candidateTicks,
  describeSpot,
  POS_MAX,
  spotAt,
  spotCommand,
  spotPitch,
  TouchGesture,
  type Spot,
} from '../../../src/input/touch';
import { TOUCH, type InputContext } from '../../../src/input/types';
import type { HitMap } from '../../../src/render/types';

// 1段に2小節（4/4）。小節1は x=100〜500、小節2は x=500〜900。1拍＝100px。線の間隔15px（150%）
const GAP = 15;
function hitsFor(): HitMap {
  const columns = [];
  for (let b = 0; b <= 8; b++) columns.push({ at: b * 960, x: 100 + b * 100 + 10, row: 0 });
  return {
    notes: [],
    chords: [],
    rows: [{ measures: [0, 1], topLineY: 100, lineGap: GAP, x0: 100, x1: 900, y0: 0, y1: 300, from: 0, to: 7680 }],
    columns,
  };
}
const score2 = (fifths = 0): Score => newScore('4/4', 2, fifths);
/** 拍bの、指で触る横の位置（locate＋符頭の半分） */
const xOf = (beat: number) => 100 + beat * 100 + GAP * 0.6;
/** 高さposのy */
const yOf = (pos: number) => 100 + (pos * GAP) / 2;

function ctxOf(score: Score, extra: Partial<InputContext> = {}): InputContext {
  return {
    score: () => score,
    selection: () => ({ kind: 'cursor', at: 0 }),
    duration: () => 960,
    mode: () => 'overwrite',
    hits: () => hitsFor(),
    ...extra,
  };
}

describe('選べる位置（POC-03と同じ規則）', () => {
  it('上書き：音価のます目＋音の頭', () => {
    expect(candidateTicks(score2(), 1, 960, 'overwrite')).toEqual([3840, 4800, 5760, 6720]);
    expect(candidateTicks(score2(), 0, 480, 'overwrite')).toHaveLength(8);
  });
  it('付点はその半分の細かさ、4分より粗くしない', () => {
    expect(candidateTicks(score2(), 0, 1440, 'overwrite')).toEqual([0, 480, 960, 1440, 1920, 2400, 2880, 3360]);
    expect(candidateTicks(score2(), 0, 3840, 'overwrite')).toEqual([0, 960, 1920, 2880]);
  });
  it('入力カーソルの位置も選べる（休符のあと裏拍から2分音符を続けて入れる）', () => {
    expect(candidateTicks(score2(), 0, 1920, 'overwrite', 3360)).toEqual([0, 960, 1920, 2880, 3360]);
    expect(candidateTicks(score2(), 0, 1920, 'overwrite', 4000)).toEqual([0, 960, 1920, 2880]);
  });
  it('挿入：音の頭だけ。最後の小節は終わりも', () => {
    expect(candidateTicks(score2(), 0, 960, 'insert')).toEqual([0]);
    expect(candidateTicks(score2(), 1, 960, 'insert')).toEqual([3840, 7680]);
  });
});

describe('指の位置 → 入れる場所', () => {
  it('拍と高さ（第5線＝F5、第1線＝E4）', () => {
    const s = score2();
    const a = spotAt(hitsFor(), s, xOf(5) + 20, yOf(0) + 3, 960, 'overwrite')!;
    expect(a).toMatchObject({ at: 4800, measure: 1, row: 0, pos: 0, outside: false });
    expect(spotPitch(hitsFor(), s, a)).toEqual({ step: 'F', alter: 0, octave: 5 });
    const b = spotAt(hitsFor(), s, xOf(0) - 20, yOf(8), 960, 'overwrite')!;
    expect(b.at).toBe(0);
    expect(spotPitch(hitsFor(), s, b)).toEqual({ step: 'E', alter: 0, octave: 4 });
  });
  it('調号の♯♭を付ける（ニ長調のF→F♯）', () => {
    const s = score2(2);
    const a = spotAt(hitsFor(), s, xOf(1), yOf(0), 960, 'overwrite')!;
    expect(spotPitch(hitsFor(), s, a)).toEqual({ step: 'F', alter: 1, octave: 5 });
  });
  it('加線3本の外は範囲外で、コマンドを出さない', () => {
    const s = score2();
    const a = spotAt(hitsFor(), s, xOf(1), yOf(POS_MAX + 1), 960, 'overwrite')!;
    expect(a.outside).toBe(true);
    expect(spotCommand(hitsFor(), ctxOf(s), a)).toBeUndefined();
    expect(describeSpot(hitsFor(), s, a).name).toBe('範囲外');
  });
  it('確定のコマンド：音（休符を選んでいれば休符）', () => {
    const s = score2();
    const a = spotAt(hitsFor(), s, xOf(2), yOf(6), 960, 'overwrite')!;
    expect(spotCommand(hitsFor(), ctxOf(s), a)).toEqual({
      type: 'note.enter',
      at: 1920,
      len: 960,
      pitch: { step: 'G', alter: 0, octave: 4 },
      mode: 'overwrite',
    });
    expect(spotCommand(hitsFor(), ctxOf(s, { rest: () => true }), a)).toMatchObject({ pitch: null });
  });
  it('拡大鏡の文字：音名と「小節・拍」', () => {
    const s = score2(-1);
    const a = spotAt(hitsFor(), s, xOf(6), yOf(4), 480, 'overwrite')!;
    expect(describeSpot(hitsFor(), s, a)).toEqual({ name: 'B♭4', where: '2小節 3拍' });
    const half = spotAt(hitsFor(), s, xOf(6.5), yOf(4), 480, 'overwrite')!;
    expect(describeSpot(hitsFor(), s, half).where).toBe('2小節 3.5拍');
  });
});

describe('指の動きの判定（設計文書§3.2の数値）', () => {
  const s = score2();
  const spot = (): Spot => spotAt(hitsFor(), s, xOf(1), yOf(4), 960, 'overwrite')!;

  it('0.25秒より前に離すと、置いた所で確定', () => {
    const g = new TouchGesture();
    expect(g.down(1, 10, 10, 1000, spot()).kind).toBe('show');
    expect(g.move(1, 14, 13).kind).toBe('none');
    const r = g.up(1, 1100);
    expect(r).toMatchObject({ kind: 'commit', adjusted: false, holdMs: 100 });
    expect(r.kind === 'commit' && r.spot.at).toBe(960);
  });
  it('10pxより大きく動いたらスクロール扱いでやめる', () => {
    const g = new TouchGesture();
    g.down(1, 10, 10, 1000, spot());
    expect(g.move(1, 10, 10 + TOUCH.scrollPx + 1)).toEqual({ kind: 'cancel', reason: 'moved' });
    expect(g.up(1, 1100).kind).toBe('none');
  });
  it('調整モード：下へ15pxで1段下、右へ30pxで次の位置（同じ小節の中まで）', () => {
    const g = new TouchGesture();
    g.down(1, 10, 10, 1000, spot());
    expect(g.hold()).toMatchObject({ kind: 'show', adjusting: true });
    // 調整モードでは10px以上動いてもやめない
    expect(g.move(1, 10, 10 + 2 * TOUCH.pitchStepPx)).toMatchObject({ kind: 'show', pitchChanged: true, spot: { pos: 6 } });
    expect(g.move(1, 10 + TOUCH.posStepPx, 10 + 2 * TOUCH.pitchStepPx)).toMatchObject({
      pitchChanged: false,
      spot: { at: 1920 },
    });
    // 小節の外へは出ない
    expect(g.move(1, 10 + 10 * TOUCH.posStepPx, 10 + 2 * TOUCH.pitchStepPx)).toMatchObject({ spot: { at: 2880 } });
    const r = g.up(1, 2000);
    expect(r).toMatchObject({ kind: 'commit', adjusted: true, spot: { pos: 6, at: 2880 } });
  });
  it('スクロールが止まってから0.3秒は入力しない（POC-03の課題63）', () => {
    const g = new TouchGesture();
    g.scroll(1000);
    expect(g.down(1, 10, 10, 1000 + TOUCH.afterScrollMs - 1, spot())).toEqual({ kind: 'cancel', reason: 'quiet' });
    expect(g.down(1, 10, 10, 1000 + TOUCH.afterScrollMs + 1, spot()).kind).toBe('show');
  });
  it('指を置いている間にスクロールしたら、やめる', () => {
    const g = new TouchGesture();
    g.down(1, 10, 10, 1000, spot());
    expect(g.scroll(1050)).toEqual({ kind: 'cancel', reason: 'scroll' });
  });
  it('2本目の指が来たら（2本指の拡大）、やめる', () => {
    const g = new TouchGesture();
    g.down(1, 10, 10, 1000, spot());
    expect(g.down(2, 200, 10, 1010, spot())).toEqual({ kind: 'cancel', reason: 'multi' });
    expect(g.up(1, 1100).kind).toBe('none');
  });
  it('ブラウザーが指を取り上げたら（pointercancel）、やめる', () => {
    const g = new TouchGesture();
    g.down(1, 10, 10, 1000, spot());
    expect(g.cancel(1)).toEqual({ kind: 'cancel', reason: 'pointercancel' });
  });
  it('五線のない所は何もしない', () => {
    const g = new TouchGesture();
    expect(g.down(1, 10, 10, 1000, undefined).kind).toBe('none');
    expect(g.busy).toBe(false);
  });
});
