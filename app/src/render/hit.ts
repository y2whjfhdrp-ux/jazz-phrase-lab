// 「画面の位置→音符・時間・音高」の対応表を引く道具。B2（選択の表示）・C1（タップ）・C3（画面の配置）が使う。
// 座標はすべてCSSピクセルで、SVGの左上が0,0（スクロールや画面上の位置は使う側で引いておく）。
import type { Pitch, Score } from '../core/model/score';
import type { HitMap, NoteHit, StaffRow } from './types';

/** Tickの位置 → 画面のx（同じ段の前後の列の間を比例で割る）と段 */
export function locate(hits: HitMap, at: number): { x: number; row: number } {
  const cols = hits.columns;
  let prev = cols[0]!;
  for (const c of cols) {
    if (c.at === at) return { x: c.x - 10, row: c.row };
    if (c.at > at) {
      if (c.row !== prev.row || c.at === prev.at) return { x: prev.x - 10, row: prev.row };
      return { x: prev.x - 10 + ((c.x - prev.x) * (at - prev.at)) / (c.at - prev.at), row: prev.row };
    }
    prev = c;
  }
  return { x: prev.x, row: prev.row };
}

/** yがどの段か（段と段の間は近いほう） */
export function rowAt(hits: HitMap, y: number): number | undefined {
  const i = hits.rows.findIndex((r) => y >= r.y0 && y < r.y1);
  if (i >= 0) return i;
  if (!hits.rows.length) return undefined;
  return y < hits.rows[0]!.y0 ? 0 : hits.rows.length - 1;
}

/**
 * その点にある音符・休符（前打音を含む）。四角の外側 slop ピクセルまでは当たりにする。
 * 重なったときは、四角の中心にいちばん近いもの。
 */
export function noteAt(hits: HitMap, x: number, y: number, slop = 0): NoteHit | undefined {
  let best: NoteHit | undefined;
  let bestD = Infinity;
  for (const n of hits.notes) {
    if (x < n.x - slop || x > n.x + n.w + slop || y < n.y - slop || y > n.y + n.h + slop) continue;
    const d = Math.hypot(x - (n.x + n.w / 2), y - (n.y + n.h / 2));
    if (d < bestD) {
      best = n;
      bestD = d;
    }
  }
  return best;
}

/** 第5線（いちばん上の線）の音（C0を0とした白鍵の番号）：ト音記号はF5、ヘ音記号はA3 */
const TOP_LINE: Record<Score['clef'], number> = { treble: 5 * 7 + 3, bass: 3 * 7 + 5 };
const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;

/** その段の高さyにある音の位置（線か間）。♯♭は付けない（調号・臨時記号は使う側で決める） */
export function pitchAt(row: StaffRow, y: number, clef: Score['clef']): Pick<Pitch, 'step' | 'octave'> {
  const s = Math.round((y - row.topLineY) / (row.lineGap / 2));
  const n = TOP_LINE[clef] - s;
  const octave = Math.floor(n / 7);
  return { step: STEPS[n - octave * 7]!, octave };
}

/** その段のxにいちばん近い「時間の列」のTick（音符のない所にコードやカーソルを置くとき） */
export function timeAt(hits: HitMap, x: number, row: number): number | undefined {
  let best: number | undefined;
  let bestD = Infinity;
  for (const c of hits.columns) {
    if (c.row !== row) continue;
    const d = Math.abs(c.x - 10 - x);
    if (d < bestD) {
      best = c.at;
      bestD = d;
    }
  }
  return best;
}
