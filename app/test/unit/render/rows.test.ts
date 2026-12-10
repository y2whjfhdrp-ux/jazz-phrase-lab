// @vitest-environment jsdom
// Phase 5 D1：段の割り方（render/rows.ts）。印刷用（1段に最大4小節）でも、画面の折り返し・一段でも、
// 全部の小節をちょうど1回ずつ、順番どおりに段へ入れる（設計§6.2「欠けない・重ならない」の計算の側）。
// 譜面：POC-14の11譜面（TD23〜26・30、X01〜X05、T01）、描画の検証ケース（R01〜・拍子10種など）、5,000件のデモの元の16譜面。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Score } from '../../../src/core/model/score';
import { importMusicXml } from '../../../src/io/musicxml/import';
import { demoScore, TEMPLATES } from '../../../src/library/demo';
import { PRINT_PER_ROW, PRINT_SQUEEZE, PRINT_WIDTH } from '../../../src/print/layout';
import { barMins, splitRows } from '../../../src/render/rows';
import { cases } from '../../e2e/render/cases';

const P14 = join(__dirname, '../../../../poc-14/app/fixtures');
export const POC14 = ['TD23.mxl', 'TD24.mxl', 'TD25.mxl', 'TD26.mxl', 'TD30.mxl', 'X01.mxl', 'X02.mxl', 'X03.mxl', 'X04.mxl', 'X05.mxl', 'T01.musicxml'];

function load(file: string): Score {
  const r = importMusicXml(file, new Uint8Array(readFileSync(join(P14, file))));
  if (!r.ok) throw new Error(`${file}：${r.message}`);
  return r.score;
}

const all: [string, Score][] = [
  ...POC14.map((f) => [f, load(f)] as [string, Score]),
  ...Object.entries(cases),
  ...Array.from({ length: TEMPLATES }, (_, k) => [`demo${k + 1}`, demoScore(k + 1)] as [string, Score]),
];

const flat = (rows: number[][]) => rows.flat();
const seq = (n: number) => Array.from({ length: n }, (_, i) => i);

describe('段の割り方：全部の小節をちょうど1回ずつ', () => {
  it('譜面がそろっている（POC-14の11・検証ケース・デモ16）', () => {
    expect(all.length).toBeGreaterThanOrEqual(11 + 16 + 30);
  });

  it.each(all)('%s：印刷用（A4縦・1段に最大4小節）', (_, score) => {
    const rows = splitRows(score, barMins(score), { layout: 'wrap', inner: PRINT_WIDTH, maxPerRow: PRINT_PER_ROW, squeeze: PRINT_SQUEEZE });
    expect(flat(rows)).toEqual(seq(score.measures.length));
    for (const r of rows) {
      expect(r.length).toBeGreaterThanOrEqual(1);
      expect(r.length).toBeLessThanOrEqual(PRINT_PER_ROW);
    }
  });

  it.each(all)('%s：画面の折り返し・一段も今までどおり全部入る', (_, score) => {
    for (const inner of [300, 700, 1400]) {
      expect(flat(splitRows(score, barMins(score), { layout: 'wrap', inner }))).toEqual(seq(score.measures.length));
    }
    expect(splitRows(score, barMins(score), { layout: 'line', inner: 300 })).toEqual([seq(score.measures.length)]);
  });

  it('ふつうの4/4の8分音符の楽譜は、印刷で1段にちょうど4小節', () => {
    const score = demoScore(1);
    const rows = splitRows(score, barMins(score), { layout: 'wrap', inner: PRINT_WIDTH, maxPerRow: PRINT_PER_ROW, squeeze: PRINT_SQUEEZE });
    expect(rows[0]).toHaveLength(Math.min(4, score.measures.length));
  });

  it('混んだ小節（32分音符が32個）は4小節入らないので、1段の小節を減らす（重ねて描かない）', () => {
    const score = cases.R02!;
    const rows = splitRows(score, barMins(score), { layout: 'wrap', inner: PRINT_WIDTH, maxPerRow: PRINT_PER_ROW, squeeze: PRINT_SQUEEZE });
    expect(flat(rows)).toEqual(seq(score.measures.length));
    expect(Math.min(...rows.map((r) => r.length))).toBe(1);
  });
});
