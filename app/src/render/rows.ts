// 段の割り方（score-render.ts から画面を使わない計算だけを分けたもの。Phase 5 D1）。
// - 小節の幅は中身の量（音符・前打音・コードネームの数）で決める
// - 折り返し（wrap）は入るだけ横に並べる。一段（line）は全部を1段に
// - 印刷（D1）は折り返しに「1段に最大何小節」と「少し詰めてよい」を足す（A4縦で1段4小節。入らなければ4より少なくする）
// 全部の小節をちょうど1回ずつ、順番どおりに段へ入れる（test/unit/render/rows.test.ts が確かめる）。
import type { Score } from '../core/model/score';
import { chordText } from './chord-text';

function fifthsAt(score: Score, measure: number): number {
  let f = 0;
  for (const k of score.keys) if (k.measure <= measure) f = k.fifths;
  return f;
}

/** 各小節の中身に必要な幅（段の頭の記号の分は別。倍率1のときの単位） */
export function barMins(score: Score): number[] {
  return score.measures.map((m) => {
    const events = score.events.filter((e) => e.at >= m.at && e.at < m.at + m.len);
    const graces = events.reduce((v, e) => v + (e.graces?.length ?? 0), 0);
    let min = Math.max(110, 50 + events.length * 30 + graces * 16);
    // コードネームが重ならないだけの幅（文字幅は1文字9pxの見積もり）
    const cs = score.chords.filter((c) => !c.hidden && c.at >= m.at && c.at < m.at + m.len);
    if (cs.length) {
      const widths = cs.map((c) => chordText(c).length * 9 + 14);
      min = Math.max(min, 40 + widths.reduce((a, b) => a + b, 0));
      const last = cs[cs.length - 1]!;
      min = Math.max(min, 30 + widths[widths.length - 1]! / Math.max(0.15, 1 - (last.at - m.at) / m.len));
    }
    return min;
  });
}

/** 段の頭（音部記号・調号）と途中の拍子・調号の変わり目に要る幅 */
export function headWidth(score: Score, i: number, first: boolean): number {
  const f = fifthsAt(score, i);
  const prev = score.measures[i - 1];
  let w = 0;
  if (first) w += 40 + Math.abs(f) * 11;
  else if (prev && f !== fifthsAt(score, i - 1)) w += 14 + Math.abs(f) * 11;
  if (!prev || prev.time !== score.measures[i]!.time) w += 30;
  return w;
}

export interface RowOptions {
  layout: 'wrap' | 'line';
  /** 描ける幅（倍率1の単位） */
  inner: number;
  /** 折り返しのとき、1段に入れる小節の最大の数（印刷用。なければ幅だけで決める） */
  maxPerRow?: number;
  /** 段に詰めてよい割合（1＝詰めない。印刷用は0.75＝必要な幅の75%まで縮めてよい） */
  squeeze?: number;
}

/** 小節の番号（0から）を段ごとに分ける */
export function splitRows(score: Score, mins: number[], o: RowOptions): number[][] {
  const rows: number[][] = [[]];
  let used = 0;
  const room = (o.inner - 8) / (o.squeeze ?? 1);
  mins.forEach((min, i) => {
    const cur = rows[rows.length - 1]!;
    const need = min + headWidth(score, i, cur.length === 0);
    const full = o.layout === 'wrap' && cur.length > 0 && (used + need > room || (o.maxPerRow !== undefined && cur.length >= o.maxPerRow));
    if (full) {
      rows.push([]);
      used = 0;
    }
    const row = rows[rows.length - 1]!;
    used += min + headWidth(score, i, row.length === 0);
    row.push(i);
  });
  return rows;
}
