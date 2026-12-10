// 印刷用の楽譜（Phase 5 D1、設計§6）。画面と同じ描き方（render/score-render.ts、VexFlow）で白黒に描き、
// 段ごとに別のSVGに分ける。段ごとに分けると、印刷のCSS（break-inside: avoid）で「段の途中で改ページしない」ができる。
// 分け方：描いた楽譜の一番外側の部品（五線・音符・連桁・コードネーム・タイ…）を、高さの真ん中が一番近い段に入れる。
// 2つの段にまたがる部品（段をまたぐスラーなど）は、重なる段の両方に入れて、段の枠（viewBox）で切る。
// どの部品も1つの段にしか入らないので、同じ音符・コードネームが2回印刷されることはない（文字はまたがない）。
import type { Score } from '../core/model/score';
import { renderScore } from '../render/score-render';
import type { StaffRow } from '../render/types';
import { PRINT_PER_ROW, PRINT_SQUEEZE, PRINT_WIDTH } from './layout';

/** 段の上下に足すすき間 */
const PAD = 6;

export interface PrintRow {
  svg: SVGSVGElement;
  /** この段の小節の番号（0から） */
  measures: number[];
}

interface Part {
  el: Element;
  y0: number;
  y1: number;
}

export function renderPrintRows(score: Score): PrintRow[] {
  const r = renderScore(score, { layout: 'wrap', zoom: 1, width: PRINT_WIDTH, theme: 'light', maxPerRow: PRINT_PER_ROW, squeeze: PRINT_SQUEEZE });
  const staffs = r.hits.rows;
  // 大きさを測るあいだだけ画面の外に置く
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-100000px;top:0;visibility:hidden';
  host.appendChild(r.svg);
  document.body.appendChild(host);
  try {
    const parts: Part[] = [];
    for (const el of [...r.svg.children]) {
      if (el.classList.contains('overlay') || !(el instanceof SVGGraphicsElement)) continue;
      const b = el.getBBox();
      if (!b.width && !b.height) continue;
      parts.push({ el, y0: b.y, y1: b.y + b.height });
    }
    const center = (s: StaffRow) => s.topLineY + s.lineGap * 2;
    const nearest = (y: number) => {
      let best = 0;
      staffs.forEach((s, i) => {
        if (Math.abs(center(s) - y) < Math.abs(center(staffs[best]!) - y)) best = i;
      });
      return best;
    };
    // 段ごとの部品と、上下の端
    const own: Part[][] = staffs.map(() => []);
    const span: Part[] = [];
    for (const p of parts) {
      const rowsHit = staffs.filter((s) => center(s) >= p.y0 && center(s) <= p.y1);
      if (rowsHit.length > 1) span.push(p);
      else own[nearest((p.y0 + p.y1) / 2)]!.push(p);
    }
    return staffs.map((s, ri) => {
      const mine = own[ri]!;
      const y0 = Math.min(s.topLineY, ...mine.map((p) => p.y0)) - PAD;
      const y1 = Math.max(s.topLineY + s.lineGap * 4, ...mine.map((p) => p.y1)) + PAD;
      const svg = r.svg.cloneNode(false) as SVGSVGElement;
      for (const p of mine) svg.appendChild(p.el.cloneNode(true));
      for (const p of span) if (p.y0 < y1 && p.y1 > y0) svg.appendChild(p.el.cloneNode(true));
      // 文字（コードネーム）は塗りだけにする。VexFlowの根元の線の指定（stroke）を受け継ぐと、
      // ChromiumのPDFで同じ文字が「塗り」と「線」の2回書かれ、PDFから文字を写すと2重になる（D1で見つけた）
      for (const t of svg.querySelectorAll('text')) t.setAttribute('stroke', 'none');
      svg.setAttribute('viewBox', `0 ${y0} ${r.width} ${y1 - y0}`);
      svg.setAttribute('width', String(r.width));
      svg.setAttribute('height', String(y1 - y0));
      svg.removeAttribute('style');
      svg.setAttribute('data-testid', 'print-row');
      svg.setAttribute('data-measures', s.measures.join(','));
      svg.setAttribute('class', 'print-row');
      return { svg, measures: s.measures };
    });
  } finally {
    host.remove();
  }
}
