// 調号・分析用調性の区間（小節番号で持つ）を、小節の並びが変わった後の番号に付け直す道具。
import type { Measure } from '../../model/score';

/**
 * 区間の始まりを「元の小節の頭の位置（Tick）」に直し、toNew で新しい位置に動かしてから、
 * その位置を含む新しい小節の番号にする。同じ小節に2つ重なったら後ろ（元で後ろにあった方）を残す。
 * 曲頭（0番目）の区間は0番目のまま。
 */
export function remapSpans<T extends { measure: number }>(
  list: readonly T[],
  before: readonly Measure[],
  after: readonly Measure[],
  toNew: (tick: number) => number,
): T[] {
  const out: T[] = [];
  for (const k of list) {
    let m = 0;
    if (k.measure > 0) {
      const t = toNew(before[k.measure]?.at ?? 0);
      after.forEach((x, i) => {
        if (x.at <= t) m = i;
      });
    }
    if (out.length && out[out.length - 1]!.measure === m) out[out.length - 1] = { ...k, measure: m };
    else out.push({ ...k, measure: m });
  }
  return out;
}

/** 区間を index 番目の小節に置く（あれば置き換える）。value が null なら消す。小節順に並べる */
export function putSpan<T extends { measure: number }>(list: readonly T[], index: number, value: T | null): T[] {
  const out = list.filter((k) => k.measure !== index);
  if (value) out.push(value);
  return out.sort((a, b) => a.measure - b.measure);
}
