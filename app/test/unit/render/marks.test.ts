// @vitest-environment jsdom
// B2：選択・カーソル・再生位置の層。対応表（HitMap）だけから描くので、作り物の対応表で確かめる
import { describe, expect, it } from 'vitest';
import { MARK_COLORS, drawMarks, paintSelected, rangeSpans } from '../../../src/render/marks';
import { COLORS, withAlpha } from '../../../src/ui/tokens';
import type { HitMap } from '../../../src/render/types';

// 2段：1段目は0〜7680（x 0〜800）、2段目は7680〜15360（x 0〜800）
const hits: HitMap = {
  notes: [
    { id: 'a', soundId: 'a', at: 0, len: 960, measure: 0, row: 0, x: 100, y: 60, w: 12, h: 10 },
    { id: 'b', soundId: 'b', at: 7200, len: 480, measure: 1, row: 0, x: 700, y: 60, w: 12, h: 10 },
    { id: 'b2', soundId: 'b', at: 7680, len: 480, measure: 2, row: 1, x: 100, y: 220, w: 12, h: 10 },
    { id: 'g', graceOf: 'a', soundId: 'g', at: 0, len: 0, measure: 0, row: 0, x: 80, y: 62, w: 8, h: 7 },
  ],
  chords: [{ id: 'c1', at: 0, row: 0, x: 100, y: 20, w: 40, h: 16 }],
  rows: [
    { measures: [0, 1], topLineY: 50, lineGap: 10, x0: 0, x1: 800, y0: 0, y1: 160, from: 0, to: 7680 },
    { measures: [2, 3], topLineY: 210, lineGap: 10, x0: 0, x1: 800, y0: 160, y1: 320, from: 7680, to: 15360 },
  ],
  columns: [
    { at: 0, x: 110, row: 0 },
    { at: 3840, x: 410, row: 0 },
    { at: 7680, x: 110, row: 1 },
    { at: 11520, x: 410, row: 1 },
    { at: 15360, x: 790, row: 1 },
  ],
};
const layer = () => document.createElementNS('http://www.w3.org/2000/svg', 'g');
const q = (g: SVGGElement, id: string) => [...g.querySelectorAll(`[data-testid="${id}"]`)];

describe('選択の層', () => {
  it('区間は段ごとに分ける（段をまたぐと段の端まで）', () => {
    expect(rangeSpans(hits, 3840, 11520)).toEqual([
      { row: 0, x0: 400, x1: 800 },
      { row: 1, x0: 0, x1: 400 },
    ]);
    expect(rangeSpans(hits, 0, 3840)).toEqual([{ row: 0, x0: 0, x1: 400 }]);
    const g = layer();
    drawMarks(g, hits, { selection: { kind: 'range', from: 3840, to: 11520 }, theme: 'light' });
    expect(q(g, 'mark-range').map((e) => e.getAttribute('data-row'))).toEqual(['0', '1']);
    expect(q(g, 'cursor')).toHaveLength(0);
  });
  it('選んだ音：タイで分かれた片にもそれぞれ枠。前打音は主音を選んでも枠を付けない', () => {
    const g = layer();
    drawMarks(g, hits, { selection: { kind: 'items', ids: ['b', 'a'] }, theme: 'light' });
    expect(q(g, 'mark-item')).toHaveLength(3);
    const g2 = layer();
    drawMarks(g2, hits, { selection: { kind: 'items', ids: ['g', 'c1'] }, theme: 'dark' });
    expect(q(g2, 'mark-item').map((e) => e.getAttribute('x'))).toEqual(['76', '96']);
  });
  it('カーソルはI字（上下に短い横棒）、再生位置は下向きの三角（V5：形で見分ける）。音を選んでいる間はカーソルを出さない', () => {
    const g = layer();
    drawMarks(g, hits, { selection: { kind: 'cursor', at: 3840 }, cursor: 3840, playhead: 7680, theme: 'light' });
    const [cur] = q(g, 'cursor');
    const [ph] = q(g, 'playhead');
    expect(cur!.getAttribute('data-at')).toBe('3840');
    expect(cur!.getAttribute('data-shape')).toBe('ibeam');
    expect(cur!.querySelectorAll('rect')).toHaveLength(3);
    expect(cur!.querySelector('path')).toBeNull();
    expect(ph!.getAttribute('data-shape')).toBe('triangle');
    expect(ph!.querySelector('path')).not.toBeNull();
    expect(ph!.querySelector('circle')).toBeNull();
    // 再生位置の線は4px（カーソルは3px）
    expect(ph!.querySelector('rect')!.getAttribute('width')).toBe('4');
    const g2 = layer();
    drawMarks(g2, hits, { selection: { kind: 'items', ids: ['a'] }, cursor: 0, theme: 'light' });
    expect(q(g2, 'cursor')).toHaveLength(0);
  });
  it('区間は薄い帯＋下線（V5）', () => {
    const g = layer();
    drawMarks(g, hits, { selection: { kind: 'range', from: 0, to: 3840 }, theme: 'light' });
    const [r] = q(g, 'mark-range');
    const under = r!.querySelector('[data-part="underline"]')!;
    const band = r!.querySelector('[data-part="band"]')!;
    expect(Number(under.getAttribute('height'))).toBe(4);
    // 下線は帯の下の端に付く
    expect(Number(under.getAttribute('y')) + 4).toBe(Number(band.getAttribute('y')) + Number(band.getAttribute('height')));
    expect(under.getAttribute('fill')).toBe(COLORS.light.select);
  });
  it('選んだ音は太い枠（3px）＋薄い塗り', () => {
    const g = layer();
    drawMarks(g, hits, { selection: { kind: 'items', ids: ['a'] }, theme: 'dark' });
    const [b] = q(g, 'mark-item');
    expect(b!.getAttribute('stroke-width')).toBe('3');
    expect(b!.getAttribute('stroke')).toBe(COLORS.dark.select);
    expect(b!.getAttribute('fill')).toMatch(/^rgba\(/);
  });
  it('印の色はデザインの決まり（ui/tokens.ts）から読む', () => {
    for (const t of ['light', 'dark'] as const) {
      expect(MARK_COLORS[t].select).toBe(COLORS[t].select);
      expect(MARK_COLORS[t].playhead).toBe(COLORS[t].playhead);
      expect(MARK_COLORS[t].band).toBe(withAlpha(COLORS[t].select, t === 'light' ? 0.14 : 0.24));
    }
  });
  it('倍率で割った単位でも描ける（楽譜のSVGの中）', () => {
    const g = layer();
    drawMarks(g, hits, { selection: { kind: 'items', ids: ['a'] }, theme: 'light' }, 2);
    expect(q(g, 'mark-item')[0]!.getAttribute('x')).toBe('48');
  });
});

describe('選んだ音を塗る', () => {
  it('音を塗り、選び直すと前の音は元の色に戻る。fill="none" の形は塗らない', () => {
    document.body.innerHTML = `<svg>
      <g data-note-id="a" data-sound-id="a"><path fill="#000"/><path fill="none" stroke="#000"/>
        <g data-note-id="g" data-grace-of="a"><path fill="#000"/></g></g>
      <g data-note-id="b2" data-sound-id="b"><path fill="#000"/></g>
      <text data-chord-id="c1" fill="#000">C</text></svg>`;
    const svg = document.querySelector('svg')!;
    const paths = [...svg.querySelectorAll('path')];
    paintSelected(svg, ['a', 'b', 'c1'], 'blue');
    expect(paths.map((p) => p.style.fill)).toEqual(['blue', '', '', 'blue']);
    expect(paths[1]!.style.stroke).toBe('blue');
    expect(svg.querySelector('text')!.style.fill).toBe('blue');
    paintSelected(svg, ['g'], 'blue');
    expect(paths.map((p) => p.style.fill)).toEqual(['', '', 'blue', '']);
    expect(svg.querySelector('text')!.style.fill).toBe('');
  });
});
