// 音域の自動調整（Phase 5設計§3、O1。FR-TR-04の自動、AT-19・35）。画面を持たない計算の部品。
// - 移調した楽譜をオクターブ −2〜＋2 の5通りに動かした候補から、全部の音が音域に収まり、
//   元の楽譜の高さ（一番低い音と一番高い音の真ん中）に一番近いものを選ぶ。同じ近さなら低い方
//   （設計は −3〜＋3 だったが、手動のオクターブ・上書きのコマンド score.transpose の範囲 −2〜＋2 にそろえた）
// - どれも収まらないときは、はみ出す半音の合計が一番少ないものを選んで知らせる。旋律は変えない
// - フレーズ全体を同じだけ動かすだけなので、音程の関係は変わらない
// 12キー練習（R2）も、キーごとにここを使う。
import type { Pitch, Score } from '../model/score';
import { midi } from './spell';

/** 音域（実音のMIDIの番号。C4＝60） */
export interface PitchRange {
  low: number;
  high: number;
}

/** 音域の知らせ（画面に出す。楽譜は返す） */
export type RangeNotice =
  /** どのオクターブでも収まらない。count はいちばん少ない候補ではみ出す音の数 */
  | { kind: 'range-out'; count: number }
  /** フレーズの幅（width 半音）が設定の音域の幅（range 半音）より広い */
  | { kind: 'range-too-wide'; width: number; range: number; count: number };

export interface OctaveChoice {
  /** 選んだオクターブ（−2〜＋2） */
  octave: number;
  /** はみ出す音の数（収まれば0） */
  outside: number;
  notices: RangeNotice[];
}

export const AUTO_OCTAVES = { min: -2, max: 2 } as const;

/** 楽譜の音の高さ（前打音も。楽譜の順） */
export function pitchesOf(score: Score): Pitch[] {
  const out: Pitch[] = [];
  for (const e of score.events) {
    for (const g of e.graces ?? []) out.push(g.pitch);
    if (e.pitch) out.push(e.pitch);
  }
  return out;
}

/** 一番低い音と一番高い音（音がなければ null） */
export function spanOf(midis: readonly number[]): PitchRange | null {
  if (!midis.length) return null;
  let low = Infinity, high = -Infinity;
  for (const m of midis) {
    if (m < low) low = m;
    if (m > high) high = m;
  }
  return { low, high };
}

/** 楽譜の高さ（一番低い音と一番高い音の真ん中）。音がなければ null */
export function centerOf(score: Score): number | null {
  const s = spanOf(pitchesOf(score).map(midi));
  return s ? (s.low + s.high) / 2 : null;
}

/**
 * オクターブを選ぶ。midis は移調した後（オクターブは0）の音、center は元の楽譜の高さ。
 * allowed で候補を絞れる（楽譜に書けない高さになるものを外すため）
 */
export function chooseOctave(midis: readonly number[], center: number, range: PitchRange, allowed: (octave: number) => boolean = () => true): OctaveChoice {
  const span = spanOf(midis);
  if (!span) return { octave: 0, outside: 0, notices: [] };
  const mid = (span.low + span.high) / 2;
  let best: { octave: number; over: number; outside: number; dist: number } | null = null;
  for (let o = AUTO_OCTAVES.min; o <= AUTO_OCTAVES.max; o++) {
    if (!allowed(o)) continue;
    let over = 0, outside = 0;
    for (const m0 of midis) {
      const m = m0 + 12 * o;
      const d = m < range.low ? range.low - m : m > range.high ? m - range.high : 0;
      if (d) {
        over += d;
        outside++;
      }
    }
    const dist = Math.abs(mid + 12 * o - center);
    // はみ出しが少ない → 元の高さに近い → 低い（o を小さい順に見ているので、同じなら前のまま）
    if (!best || over < best.over || (over === best.over && dist < best.dist)) best = { octave: o, over, outside, dist };
  }
  if (!best) return { octave: 0, outside: 0, notices: [] };
  const notices: RangeNotice[] = [];
  const width = span.high - span.low;
  if (width > range.high - range.low) notices.push({ kind: 'range-too-wide', width, range: range.high - range.low, count: best.outside });
  else if (best.outside) notices.push({ kind: 'range-out', count: best.outside });
  return { octave: best.octave, outside: best.outside, notices };
}

const NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
/** MIDIの番号の音名（黒鍵は♭。60 → C4、70 → B♭4） */
export const midiName = (m: number) => `${NAMES[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;
