// 移調の芯の約束（Phase 3設計§4.1）。約束はH0、中身はT1（POC-05の transpose.js を移す）。
// 音程は「音名の文字の数」と「半音の数」の組で持つ（POC-05の方式）。完全4度上＝{ steps: 3, semitones: 5 }、
// 増4度上＝{ steps: 3, semitones: 6 }、減5度上＝{ steps: 4, semitones: 6 }。下へは両方を負にする。
import { z } from 'zod';

export const Interval = z.strictObject({
  /** 音名の文字をいくつ進めるか（−6〜＋6。C→F なら 3） */
  steps: z.number().int().min(-6).max(6),
  /** 半音をいくつ進めるか（−11〜＋11） */
  semitones: z.number().int().min(-11).max(11),
});
export type Interval = z.infer<typeof Interval>;

/** オクターブ（フレーズ全体を1オクターブずつ動かす。FR-TR-04の手動） */
export const Octave = z.number().int().min(-2).max(2);
