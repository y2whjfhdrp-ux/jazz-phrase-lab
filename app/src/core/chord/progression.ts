// メタデータの「コード進行」欄（設計文書§3.1）。保存のたびに楽譜のコードから自動で作る（手では直さない）。
// 例：D-7 G7 C△7。同じコードが続くときは1つにまとめる。検索に使う（L2）。
import type { Score } from '../model/score';
import { chordText } from '../../render/chord-text';

export function progressionOf(score: Score): string {
  const out: string[] = [];
  for (const c of [...score.chords].sort((a, b) => a.at - b.at)) {
    const t = chordText(c);
    if (out[out.length - 1] !== t) out.push(t);
  }
  return out.join(' ');
}
