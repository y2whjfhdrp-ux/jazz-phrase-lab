// B2 選択・カーソル・再生位置の表示。楽譜を描き直さずに、上に重ねた層（オーバーレイ）だけを描き替える。
// 色だけに頼らず、形でも見分けられるようにする（色の見え方に左右されないため）：
//  - 選んだ音   … 音符そのものを青く塗る＋角の丸い枠
//  - 区間       … 五線に薄い帯＋両端の太い縦線
//  - 入力カーソル … 青い縦線＋上に▼
//  - 再生位置   … オレンジの縦線＋上に●
// 座標は対応表（HitMap）と同じCSSピクセル。SVGの中の単位が違うときは unit で割る（楽譜のSVGの中は倍率で割る）。
import type { Selection } from '../core/edit/types';
import { locate } from './hit';
import type { Box, HitMap } from './types';

const SVG_NS = 'http://www.w3.org/2000/svg';

export interface MarkColors {
  /** 選んだ音・区間・カーソル */
  select: string;
  /** 選んだ音の枠の中・区間の帯（薄い色） */
  band: string;
  playhead: string;
}
export const MARK_COLORS: Record<'light' | 'dark', MarkColors> = {
  light: { select: '#0a84ff', band: 'rgba(10, 132, 255, 0.14)', playhead: '#ff9f0a' },
  dark: { select: '#409cff', band: 'rgba(64, 156, 255, 0.24)', playhead: '#ffb340' },
};

export interface Marks {
  selection?: Selection;
  /** 入力カーソルの位置（Tick） */
  cursor?: number;
  /** 再生中の位置（Tick） */
  playhead?: number;
  theme: 'light' | 'dark';
}

/** 選んでいる音・コードのid（音を選んでいないときは空） */
export function selectedIds(selection: Selection | undefined): string[] {
  return selection?.kind === 'items' ? selection.ids : [];
}

/** 選んだidに当たる音符・休符の片（タイで分かれた片も、前打音も） */
function pickedNotes(hits: HitMap, ids: string[]) {
  const set = new Set(ids);
  return hits.notes.filter((n) => set.has(n.id) || (!n.graceOf && set.has(n.soundId)));
}

function el<K extends keyof SVGElementTagNameMap>(name: K, attrs: Record<string, string | number>) {
  const e = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

/** 区間 [from, to) を段ごとの横の範囲に分ける（段をまたぐ区間は段の端まで） */
export function rangeSpans(hits: HitMap, from: number, to: number): { row: number; x0: number; x1: number }[] {
  const out: { row: number; x0: number; x1: number }[] = [];
  hits.rows.forEach((r, i) => {
    const a = Math.max(from, r.from);
    const b = Math.min(to, r.to);
    if (a >= b) return;
    const x0 = a === r.from ? r.x0 : locate(hits, a).x;
    const x1 = b === r.to ? r.x1 : locate(hits, b).x;
    out.push({ row: i, x0, x1 });
  });
  return out;
}

/** 層（<g>）の中身を描き直す */
export function drawMarks(layer: SVGGElement, hits: HitMap, marks: Marks, unit = 1): void {
  layer.replaceChildren();
  const c = MARK_COLORS[marks.theme];
  const u = (v: number) => v / unit;
  const sel = marks.selection;

  // 区間：五線に帯をかけ、両端に縦線
  if (sel?.kind === 'range' && sel.to > sel.from) {
    for (const s of rangeSpans(hits, sel.from, sel.to)) {
      const row = hits.rows[s.row]!;
      const y = row.topLineY - 10;
      const h = row.lineGap * 4 + 20;
      const g = el('g', { class: 'mark-range', 'data-testid': 'mark-range', 'data-row': s.row });
      g.append(
        el('rect', { x: u(s.x0), y: u(y), width: u(s.x1 - s.x0), height: u(h), fill: c.band }),
        el('rect', { x: u(s.x0 - 1.5), y: u(y), width: u(3), height: u(h), fill: c.select }),
        el('rect', { x: u(s.x1 - 1.5), y: u(y), width: u(3), height: u(h), fill: c.select }),
      );
      layer.append(g);
    }
  }

  // 選んだ音・コード：角の丸い枠
  const ids = selectedIds(sel);
  if (ids.length) {
    const boxes: Box[] = [...pickedNotes(hits, ids), ...hits.chords.filter((ch) => ids.includes(ch.id))];
    for (const b of boxes) {
      const pad = 4;
      layer.append(
        el('rect', {
          class: 'mark-item',
          'data-testid': 'mark-item',
          x: u(b.x - pad),
          y: u(b.y - pad),
          width: u(b.w + pad * 2),
          height: u(b.h + pad * 2),
          rx: u(5),
          fill: c.band,
          stroke: c.select,
          'stroke-width': u(1.5),
        }),
      );
    }
  }

  // 縦線＋頭の形（カーソルは▼、再生位置は●）
  const line = (at: number, cls: 'cursor' | 'playhead', color: string) => {
    const pos = locate(hits, at);
    const row = hits.rows[pos.row];
    if (!row) return;
    const top = row.topLineY - 14;
    const g = el('g', { class: cls, 'data-testid': cls, 'data-at': at });
    g.append(el('rect', { x: u(pos.x - 1.5), y: u(top), width: u(3), height: u(row.lineGap * 4 + 28), fill: color }));
    if (cls === 'cursor')
      g.append(el('path', { d: `M${u(pos.x - 6)} ${u(top - 9)} L${u(pos.x + 6)} ${u(top - 9)} L${u(pos.x)} ${u(top)} Z`, fill: color }));
    else g.append(el('circle', { cx: u(pos.x), cy: u(top - 4), r: u(5), fill: color }));
    layer.append(g);
  };
  if (marks.cursor !== undefined && sel?.kind !== 'items' && sel?.kind !== 'range') line(marks.cursor, 'cursor', c.select);
  if (marks.playhead !== undefined) line(marks.playhead, 'playhead', c.playhead);
}

/**
 * 選んだ音符そのものを塗る（楽譜のSVGの中の形の色を変える）。前に塗った音は元に戻す。
 * VexFlowは形ごとに fill・stroke を書くので、style で上書きし、外すときは style を消す。
 */
export function paintSelected(svg: SVGSVGElement, ids: string[], color: string): void {
  for (const e of svg.querySelectorAll<SVGElement>('[data-selected]')) {
    e.removeAttribute('data-selected');
    for (const p of [e, ...e.querySelectorAll<SVGElement>('path, rect, text')]) {
      p.style.removeProperty('fill');
      p.style.removeProperty('stroke');
    }
  }
  if (!ids.length) return;
  const set = new Set(ids);
  for (const e of svg.querySelectorAll<SVGElement>('[data-note-id]')) {
    const id = e.getAttribute('data-note-id')!;
    const sound = e.getAttribute('data-sound-id');
    const hit = set.has(id) || (sound !== null && set.has(sound));
    if (!hit) continue;
    e.setAttribute('data-selected', 'true');
    for (const p of e.querySelectorAll<SVGElement>('path, rect, text')) {
      // 主音を選んだとき、中の前打音は塗らない（前打音は自分のidで選ぶ）
      const owner = p.closest('[data-note-id]');
      if (owner !== e) continue;
      if (p.getAttribute('fill') !== 'none') p.style.fill = color;
      // 符尾（棒）は stroke を書かずに親から受け継ぐので、「none」以外はすべて塗る
      if (p.getAttribute('stroke') !== 'none') p.style.stroke = color;
    }
  }
  for (const t of svg.querySelectorAll<SVGElement>('[data-chord-id]')) {
    if (!set.has(t.getAttribute('data-chord-id')!)) continue;
    t.setAttribute('data-selected', 'true');
    t.style.fill = color;
  }
}
