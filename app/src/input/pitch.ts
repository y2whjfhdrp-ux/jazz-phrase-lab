// 音名（A〜G）から音高を決める（PCキー）。後半は画面鍵盤・Jキー（綴り替え）の道具（C2）。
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
  const fifths = fifthsAt(score, at);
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

// ---- C2：画面鍵盤・Jキー（綴り替え）で使う道具 ----

const SEMI: Record<Letter, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** 音高を半音の番号に（C4＝60。MIDIと同じ） */
export function semitone(p: Pitch): number {
  return (p.octave + 1) * 12 + SEMI[p.step] + p.alter;
}

/** 位置atで効いている調号（♯の数、♭は負） */
export function fifthsAt(score: Score, at: number): number {
  const measure = score.measures.findIndex((m) => at >= m.at && at < m.at + m.len);
  let fifths = 0;
  for (const k of score.keys) if (k.measure <= Math.max(0, measure)) fifths = k.fifths;
  return fifths;
}

/** 同じ高さの書き方（𝄫〜𝄪）を、五線の下の段から順に全部 */
export function spellings(p: Pitch): Pitch[] {
  const target = semitone(p);
  const out: Pitch[] = [];
  for (let line = (p.octave - 1) * 7; line <= (p.octave + 1) * 7 + 6; line++) {
    const step = ORDER[((line % 7) + 7) % 7]!;
    const octave = Math.floor(line / 7);
    const alter = target - ((octave + 1) * 12 + SEMI[step]);
    if (alter >= -2 && alter <= 2 && octave >= 0 && octave <= 9) out.push({ step, alter, octave });
  }
  return out;
}

/** Jキー：次の綴り（MuseScoreと同じく、押すたびに順に替わる。例：G4 → F𝄪4 → A𝄫4 → G4、G♯4 ⇄ A♭4） */
export function nextSpelling(p: Pitch): Pitch {
  // 臨時記号の少ない順に回す（同じ数なら下の段から）
  const all = spellings(p).sort((a, b) => Math.abs(a.alter) - Math.abs(b.alter));
  const i = all.findIndex((q) => q.step === p.step && q.octave === p.octave);
  return all[(i + 1) % all.length]!;
}
