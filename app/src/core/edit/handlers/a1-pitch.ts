// 音高の上げ下げ（▲▼・↑↓・Ctrl＋↑↓）。POC-03の semitone を Pitch の形に移したもの。
// 半音上げは♯、下げは♭で書く：C→C♯→D、E→F、D→D♭→C。
import type { Pitch } from '../../model/score';

const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;
const SEMI = [0, 2, 4, 5, 7, 9, 11];

/** 鳴る高さ（MIDIの番号。C4＝60） */
export const midiOf = (p: Pitch) => 12 * (p.octave + 1) + SEMI[STEPS.indexOf(p.step)]! + p.alter;

/** 隣の音名（dir=1で上、-1で下）。BからCへはオクターブが上がる */
function neighbor(p: Pitch, dir: 1 | -1): { step: Pitch['step']; octave: number } {
  const i = STEPS.indexOf(p.step) + dir;
  if (i > 6) return { step: 'C', octave: p.octave + 1 };
  if (i < 0) return { step: 'B', octave: p.octave - 1 };
  return { step: STEPS[i]!, octave: p.octave };
}

/** 半音1つ上げる（dir=1）・下げる（dir=-1） */
export function semitone(p: Pitch, dir: 1 | -1): Pitch {
  // 逆向きの臨時記号がついていれば、それを1つ減らす（B♭→B、C♯→C）
  if (p.alter * dir < 0) return { ...p, alter: p.alter + dir };
  // 何もついていなくて、同じ音名に♯（♭）を付けられるとき（C→C♯、D→D♭）
  const edge = dir > 0 ? 'EB' : 'CF';
  if (p.alter === 0 && !edge.includes(p.step)) return { ...p, alter: dir };
  // それ以外は隣の音名へ移り、鳴る高さが1つずれるように臨時記号を付ける（E→F、E♯→F♯、F♭→E♭）
  const n = neighbor(p, dir);
  const plain = midiOf({ ...n, alter: 0 });
  return { ...n, alter: midiOf(p) + dir - plain };
}

/** オクターブ上げ下げ */
export const octave = (p: Pitch, dir: 1 | -1): Pitch => ({ ...p, octave: p.octave + dir });

/** 楽譜データで書ける音高か（オクターブ0〜9、臨時記号は𝄫〜𝄪） */
export const inRange = (p: Pitch) => p.octave >= 0 && p.octave <= 9 && p.alter >= -2 && p.alter <= 2;
