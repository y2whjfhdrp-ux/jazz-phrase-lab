// 調号の計算（画面に頼らない）
import type { Pitch } from './score';

const SHARPS = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];

/** 調号（fifths：♯の数、♭は負）での、その音名の変化（♯＝1、♭＝-1、なし＝0） */
export function keyAlter(fifths: number, step: Pitch['step']): number {
  if (fifths > 0) return SHARPS.slice(0, fifths).includes(step) ? 1 : 0;
  if (fifths < 0) return [...SHARPS].reverse().slice(0, -fifths).includes(step) ? -1 : 0;
  return 0;
}
