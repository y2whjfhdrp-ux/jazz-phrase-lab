// 描画の検証ページ（Playwrightから開く）。ケースを描いて、画面の符頭と対応表を突き合わせた結果を返す。
import { renderScore } from '../../../src/render/score-render';
import { locate, noteAt, pitchAt, rowAt, timeAt } from '../../../src/render/hit';
import type { RenderOptions, RenderResult } from '../../../src/render/types';
import { cases } from './cases';

const sheet = document.querySelector<HTMLDivElement>('#sheet')!;
const port = document.querySelector<HTMLDivElement>('#port')!;

type Opts = Partial<RenderOptions> & { portWidth?: number };
let current: RenderResult | undefined;

function show(name: string, o: Opts = {}) {
  const score = cases[name];
  if (!score) throw new Error(`ケース${name}がありません`);
  const width = o.width ?? 960;
  port.style.width = `${o.portWidth ?? width + 2}px`;
  const t0 = performance.now();
  current = renderScore(score, { layout: 'wrap', zoom: 1, theme: 'light', ...o, width });
  sheet.replaceChildren(current.svg);
  return { ms: performance.now() - t0, r: current };
}

/** 符頭（前打音も）の画面上の中心を、対応表で引いて同じ音符が返るか */
function verifyHits() {
  const r = current!;
  const out: { id: string; found: string | null; soundId: string | null; at: number | null; x: number; y: number }[] = [];
  for (const el of r.svg.querySelectorAll<SVGGElement>('[data-note-id]:not([data-rest])')) {
    const id = el.getAttribute('data-note-id')!;
    // 前打音は主音のまとまりの中にあるので、自分の符頭だけを見る
    // 符頭の形（.vf-notehead の直下のpath）の最初のもの。棒や臨時記号の形は除く
    const head = [...el.querySelectorAll<SVGPathElement>('.vf-notehead > path')].find(
      (p) => p.closest('[data-note-id]') === el,
    );
    if (!head) {
      out.push({ id, found: null, soundId: null, at: null, x: NaN, y: NaN });
      continue;
    }
    head.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const b = head.getBoundingClientRect();
    const svgBox = r.svg.getBoundingClientRect();
    const x = b.x + b.width / 2 - svgBox.x;
    const y = b.y + b.height / 2 - svgBox.y;
    const hit = noteAt(r.hits, x, y);
    out.push({ id, found: hit?.id ?? null, soundId: hit?.soundId ?? null, at: hit?.at ?? null, x, y });
  }
  return out;
}

const count = (sel: string) => current!.svg.querySelectorAll(sel).length;

declare global {
  interface Window {
    JPL: unknown;
  }
}
window.JPL = { cases, show: (n: string, o?: Opts) => ({ ms: show(n, o).ms, ...summary() }), verifyHits, count, current: () => current, locate, noteAt, pitchAt, rowAt, timeAt, port };

function summary() {
  const r = current!;
  return { width: r.width, height: r.height, hits: r.hits, rows: r.hits.rows.length };
}
