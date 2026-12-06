// L1：遅延描画（画面に見えている行だけを作る）の計算。部品を足さず自前で書く（2026-12-07 了解済みの判断点1）。
// 行の高さはそろえる。ページ全体のスクロール（iPadで自然に動く）に合わせて、見えている範囲を求める。

export interface Range {
  /** 作る行の最初（含む）と終わり（含まない） */
  start: number;
  end: number;
}

/**
 * @param top 一覧の上端が、画面の上端からどれだけ下にあるか（スクロールすると負になる）
 * @param viewport 画面の高さ
 * @param rowHeight 1行の高さ
 * @param count 行の数
 * @param overscan 見えている範囲の外に、上下それぞれ何行余分に作るか（速くスクロールしても白くならないように）
 */
export function visibleRange(top: number, viewport: number, rowHeight: number, count: number, overscan = 6): Range {
  if (count <= 0 || rowHeight <= 0) return { start: 0, end: 0 };
  const first = Math.floor(-top / rowHeight);
  const last = Math.ceil((viewport - top) / rowHeight);
  const start = Math.max(0, Math.min(count, first - overscan));
  const end = Math.max(start, Math.min(count, last + overscan));
  return { start, end };
}
