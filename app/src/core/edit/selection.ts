// 選択の計算（A5）。楽譜を変えない道具なので、コマンドにはしない。PCキー・マウス・iPadの state から使う。
//   selectionSpan  選択が占める時間 [from, to)
//   extendBy       Shift＋←→：区間を次・前の音の境目まで広げる・縮める
//   joinSpans      Shift＋クリック・「ここから区間」：2つの選択をつないだ区間
import type { Score } from '../model/score';
import { toSounding } from './renotate';
import type { Selection } from './types';

const endOf = (score: Score) => score.measures.reduce((t, m) => Math.max(t, m.at + m.len), 0);

/** 選択が占める時間。音を選んでいるときは、タイでつながった音全体 */
export function selectionSpan(score: Score, sel: Selection): { from: number; to: number } | undefined {
  if (sel.kind === 'cursor') return { from: sel.at, to: sel.at };
  if (sel.kind === 'range') return { from: sel.from, to: sel.to };
  const ids = new Set(sel.ids);
  const picked = score.events.filter((e) => ids.has(e.id) || e.graces?.some((g) => ids.has(g.id)));
  if (!picked.length) return undefined;
  const notes = toSounding(score.events);
  let from = Infinity, to = -Infinity;
  for (const e of picked) {
    const n = notes.find((x) => x.at <= e.at && e.at < x.at + x.len)!;
    from = Math.min(from, n.at);
    to = Math.max(to, n.at + n.len);
  }
  return { from, to };
}

/** 長さが0なら入力カーソル、そうでなければ区間 */
export const spanSelection = (from: number, to: number): Selection =>
  from === to ? { kind: 'cursor', at: from } : { kind: 'range', from: Math.min(from, to), to: Math.max(from, to) };

/** 2つの選択をつないだ区間（どちらかが占める時間の端から端まで） */
export function joinSpans(score: Score, a: Selection, b: Selection): Selection | undefined {
  const x = selectionSpan(score, a), y = selectionSpan(score, b);
  if (!x || !y) return undefined;
  return spanSelection(Math.min(x.from, y.from), Math.max(x.to, y.to));
}

/**
 * Shift＋→：区間の終わりを次の音の境目へ。Shift＋←：終わりを前の境目へ戻す
 * （戻すと区間がなくなるときは、頭を前の境目へ広げる）。
 */
export function extendBy(score: Score, sel: Selection, dir: -1 | 1): Selection | undefined {
  const span = selectionSpan(score, sel);
  if (!span) return undefined;
  const marks = [...new Set([...toSounding(score.events).map((n) => n.at), endOf(score)])].sort((a, b) => a - b);
  let { from, to } = span;
  if (dir > 0) {
    const next = marks.find((t) => t > to);
    if (next === undefined) return undefined;
    to = next;
  } else {
    const back = marks.filter((t) => t < to).at(-1);
    if (back !== undefined && back > from) to = back;
    else {
      const before = marks.filter((t) => t < from).at(-1);
      if (before === undefined) return undefined;
      from = before;
    }
  }
  return spanSelection(from, to);
}
