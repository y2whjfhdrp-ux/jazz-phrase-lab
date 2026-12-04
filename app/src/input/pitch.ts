// 音名（A〜G）から音高を決める（PCキー・仮の音名ボタンで共通）。C2の画面鍵盤もここを使える。
// MuseScoreと同じ：直前の音にいちばん近いオクターブ、調号の♯♭を付ける。
import type { Pitch, Score } from '../core/model/score';
import { keyAlter } from '../core/model/key';

const ORDER = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;
export type Letter = (typeof ORDER)[number];

/** 位置atより前で最後の音 */
export function previousPitch(score: Score, at: number): Pitch | undefined {
  let last: Pitch | undefined;
  for (const e of score.events) {
    if (e.at >= at) break;
    if (e.pitch) last = e.pitch;
  }
  return last;
}

export function pitchFromLetter(score: Score, at: number, letter: Letter): Pitch {
  const measure = score.measures.findIndex((m) => at >= m.at && at < m.at + m.len);
  let fifths = 0;
  for (const k of score.keys) if (k.measure <= Math.max(0, measure)) fifths = k.fifths;
  const prev = previousPitch(score, at);
  // 前に音がなければ、ト音記号はC4〜B4、ヘ音記号はC3〜B3の中
  if (!prev) return { step: letter, alter: keyAlter(fifths, letter), octave: score.clef === 'bass' ? 3 : 4 };
  const base = prev.octave * 7 + ORDER.indexOf(prev.step);
  const idx = ORDER.indexOf(letter);
  // 候補（同じ・上・下のオクターブ）のうち、音名の段の差がいちばん小さいもの
  // （7段で1オクターブなので、差はかならず3段以内に決まる）
  let best = prev.octave;
  for (const oct of [prev.octave - 1, prev.octave + 1])
    if (Math.abs(oct * 7 + idx - base) < Math.abs(best * 7 + idx - base)) best = oct;
  const octave = Math.min(9, Math.max(0, best));
  return { step: letter, alter: keyAlter(fifths, letter), octave };
}
