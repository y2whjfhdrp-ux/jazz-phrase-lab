// L1：一覧の各行に出す楽譜の小さなプレビュー（画面のない部分）。Phase 2設計§5.1。
// - 先頭の数小節だけを切り出した楽譜を作る（描画はPhase 1の renderScore をそのまま使う）。
// - 何小節出すかは、描ける幅で決める（2〜4小節）。
// - 描いた絵（SVGの文字列）は「id＋更新日時＋明暗＋小節数」で覚えておき、変わらなければ描き直さない。
import type { Score } from '../core/model/score';

/** 幅（CSSピクセル）から、プレビューに出す小節の数を決める（弱起は数えない） */
export function previewMeasures(width: number): number {
  // 8分音符が並ぶ小節で、五線が小さくなりすぎない目安
  if (width < 500) return 2;
  if (width < 700) return 3;
  return 4;
}

/**
 * 先頭の count 小節（弱起があればそれに加えて）だけの楽譜にする。
 * 終わりをまたぐタイは印を外し、スラーは相手がいなくなるので落とす（楽譜の約束を守る）
 */
export function headOfScore(score: Score, count: number): Score {
  const k = Math.min(score.measures.length, count + (score.measures[0]?.pickup ? 1 : 0));
  if (k >= score.measures.length) return score;
  const measures = score.measures.slice(0, k);
  const last = measures[measures.length - 1]!;
  const end = last.at + last.len;
  // 終わりで切れるタイは「次へつながる」印を外す（行き先の音がなくなるため）
  const events = score.events
    .filter((e) => e.at < end)
    .map((e) => {
      if (!e.tie?.start || e.at + e.len < end) return e;
      const { tie, ...rest } = e;
      return tie.stop ? { ...rest, tie: { start: false, stop: true } } : rest;
    });
  const ids = new Set<string>();
  for (const e of events) {
    ids.add(e.id);
    for (const g of e.graces ?? []) ids.add(g.id);
  }
  return {
    ...score,
    measures,
    keys: score.keys.filter((x) => x.measure < k),
    analysisKeys: score.analysisKeys.filter((x) => x.measure < k),
    events,
    chords: score.chords.filter((c) => c.at < end),
    slurs: score.slurs.filter((s) => ids.has(s.from) && ids.has(s.to)),
  };
}

/** 絵を覚えておく鍵。更新日時が変われば別の鍵になる（＝描き直す） */
export const previewKey = (id: string, updatedAt: string, theme: string, count: number) => `${id}@${updatedAt}@${theme}@${count}`;

/** 描いた絵を覚えておく入れ物。古いものから捨てる（5,000件でもメモリーを使いすぎない） */
export class PreviewCache {
  private map = new Map<string, string>();
  constructor(private readonly limit = 400) {}
  get(key: string): string | undefined {
    const v = this.map.get(key);
    if (v !== undefined) {
      // 使ったものを新しい側へ
      this.map.delete(key);
      this.map.set(key, v);
    }
    return v;
  }
  set(key: string, svg: string) {
    this.map.delete(key);
    this.map.set(key, svg);
    while (this.map.size > this.limit) this.map.delete(this.map.keys().next().value!);
  }
  get size() {
    return this.map.size;
  }
}
