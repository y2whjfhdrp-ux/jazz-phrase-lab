// E2：楽譜の上のコード名を描く。△・♭・♯・𝄫・𝄪 は文字ではなく小さな図形（path）で描く。
// ° は小さくて見間違えやすいので、○（文字の高さくらいの輪）の図形で描く（守谷さんの要望）。
// ø はArialに入っている文字なので、iPadでも色が付く（文字のまま）。
// iPadのSafariは、SVGの中の記号の文字を、決めた色で塗らないことがあった（ダークで黒く見える。2026-12-06 iPad確認2-2）。
// 図形なら字体に左右されず、親の <g> の色（ライト・ダーク・選んだときの青）がそのまま付く。
// アルファベット・数字・括弧・「/」「-」などは今までどおり文字で描く。

const SVG_NS = 'http://www.w3.org/2000/svg';

/** 文字の字体（記号は図形なので、記号の入った字体はいらない） */
export const CHORD_FONT = 'Arial, Helvetica, sans-serif';
export const CHORD_SIZE = 16;

/**
 * 記号の形。座標は文字の大きさ16pxのときのもので、y=0が文字の並ぶ線（ベースライン）、上がマイナス。
 * advance は次の文字までの幅。どれも fill だけで描く（stroke を使うと選択の色が付かないため）。
 */
interface Shape {
  advance: number;
  paths: string[];
}

const FLAT: Shape = {
  advance: 8,
  paths: [
    // 縦の棒
    'M0.8 -13 L2.3 -13 L2.3 0 L0.8 0 Z',
    // ふくらみ（外側と内側の穴。evenodd で穴を抜く）
    'M2.3 -5.8 C4.6 -8 7.8 -7.6 7.4 -4.9 C7 -2.7 4.6 -1.1 2.3 0 Z M2.3 -1.9 C4 -2.9 5.8 -3.9 5.8 -5 C5.8 -6.4 3.8 -6.3 2.3 -4.7 Z',
  ],
};

const SHARP: Shape = {
  advance: 8.5,
  paths: [
    // 縦の棒2本
    'M2 -12.5 L3.2 -12.5 L3.2 0.5 L2 0.5 Z',
    'M5 -13.5 L6.2 -13.5 L6.2 -0.5 L5 -0.5 Z',
    // 右上がりの太い横棒2本
    'M0.3 -3.2 L7.9 -4.8 L7.9 -6.8 L0.3 -5.2 Z',
    'M0.3 -7.6 L7.9 -9.2 L7.9 -11.2 L0.3 -9.6 Z',
  ],
};

const TRIANGLE: Shape = {
  advance: 12,
  paths: ['M0.6 0 L10.6 0 L5.6 -11 Z M3.3 -1.6 L7.9 -1.6 L5.6 -6.8 Z'],
};

/** ○の形（中心 cx, cy、外の半径 r、太さ w）。evenodd で穴を抜く */
function ring(cx: number, cy: number, r: number, w: number): string {
  const circle = (rr: number) => `M${cx - rr} ${cy} A${rr} ${rr} 0 1 0 ${cx + rr} ${cy} A${rr} ${rr} 0 1 0 ${cx - rr} ${cy} Z`;
  return `${circle(r)} ${circle(r - w)}`;
}

/** ディミニッシュ：大文字の上半分くらいの高さの○ */
const DIM: Shape = { advance: 10.5, paths: [ring(5.2, -7.2, 4.4, 1.5)] };

const shift = (s: Shape, dx: number): string[] =>
  s.paths.map((d) => d.replace(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g, (_, x: string, y: string) => `${+x + dx} ${y}`));

const DOUBLE_FLAT: Shape = { advance: 14.5, paths: [...FLAT.paths, ...shift(FLAT, 6.5)] };

const DOUBLE_SHARP: Shape = {
  advance: 8,
  paths: ['M0.6 -11 L2.4 -11 L7.4 -2 L5.6 -2 Z', 'M5.6 -11 L7.4 -11 L2.4 -2 L0.6 -2 Z'],
};

export const SHAPES: Record<string, Shape> = {
  '♭': FLAT,
  '♯': SHARP,
  '△': TRIANGLE,
  '°': DIM,
  '𝄫': DOUBLE_FLAT,
  '𝄪': DOUBLE_SHARP,
};

/** コード名を「文字」と「記号」の切れ目に分ける */
export function splitChordText(text: string): { text: string; shape?: string }[] {
  const parts: { text: string; shape?: string }[] = [];
  let buf = '';
  for (const ch of text) {
    if (SHAPES[ch]) {
      if (buf) parts.push({ text: buf });
      buf = '';
      parts.push({ text: ch, shape: ch });
    } else buf += ch;
  }
  if (buf) parts.push({ text: buf });
  return parts;
}

/**
 * コード名を描いた <g> を作って parent に足す。色は <g> の fill だけに付ける（中の形は受け継ぐ）。
 * 文字の幅を測るので、parent は画面に入っている（DOMにつながっている）こと。
 */
export function drawChordLabel(parent: SVGElement, text: string, x: number, y: number, fill: string): SVGGElement {
  const g = document.createElementNS(SVG_NS, 'g') as SVGGElement;
  g.setAttribute('fill', fill);
  g.setAttribute('data-text', text);
  parent.appendChild(g);
  let at = x;
  for (const part of splitChordText(text)) {
    const shape = part.shape ? SHAPES[part.shape] : undefined;
    if (shape) {
      for (const d of shape.paths) {
        const p = document.createElementNS(SVG_NS, 'path');
        p.setAttribute('d', d);
        p.setAttribute('fill-rule', 'evenodd');
        p.setAttribute('transform', `translate(${at} ${y})`);
        p.setAttribute('data-symbol', part.shape!);
        g.appendChild(p);
      }
      at += shape.advance;
      continue;
    }
    const t = document.createElementNS(SVG_NS, 'text');
    t.textContent = part.text;
    t.setAttribute('x', String(at));
    t.setAttribute('y', String(y));
    t.setAttribute('font-family', CHORD_FONT);
    t.setAttribute('font-size', String(CHORD_SIZE));
    t.setAttribute('font-weight', 'bold');
    g.appendChild(t);
    const w = typeof t.getComputedTextLength === 'function' ? t.getComputedTextLength() : part.text.length * 9;
    at += w;
  }
  return g;
}
