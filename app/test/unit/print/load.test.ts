// Phase 5 D1：印刷用ページで並べるフレーズの読み込み（print/load.ts）と、保存するPDFの名前。
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { transposeScore, intervalBetween, referenceKeyOf } from '../../../src/core/transpose';
import { DEFAULT_NEW, createPhrase } from '../../../src/library/phrases';
import { loadPrintItems, printDocTitle } from '../../../src/print/load';
import { createLocalStore } from '../../../src/storage/local';

let n = 0;
async function setup() {
  const store = createLocalStore(`jpl-print-test-${++n}`, { legacy: null });
  const a = await createPhrase(store, { ...DEFAULT_NEW, title: 'Aのフレーズ', fifths: -2 });
  const b = await createPhrase(store, { ...DEFAULT_NEW, title: 'Bのフレーズ' });
  const c = await createPhrase(store, { ...DEFAULT_NEW, title: 'ゴミ箱のフレーズ' });
  await store.save({ ...a, meta: { ...a.meta, performer: 'J.J. Johnson', song: 'Lament' } });
  await store.trash(c.id);
  return { store, a, b, c };
}

describe('印刷するフレーズを読む', () => {
  it('ids の順に、タイトル・演奏者・出典曲・基準キーを並べる', async () => {
    const { store, a, b } = await setup();
    const r = await loadPrintItems(store, [b.id, a.id]);
    expect(r.problems).toEqual([]);
    expect(r.items.map((x) => x.title)).toEqual(['Bのフレーズ', 'Aのフレーズ']);
    expect(r.items[1]).toMatchObject({ performer: 'J.J. Johnson', song: 'Lament', key: 'B♭', transposed: false });
    expect(r.items[0]).toMatchObject({ performer: '', song: '', key: 'C' });
  });

  it('見つからない・ゴミ箱の中のものは飛ばし、理由を出す（ほかは出す）', async () => {
    const { store, a, c } = await setup();
    const r = await loadPrintItems(store, ['nai', c.id, a.id]);
    expect(r.items.map((x) => x.id)).toEqual([a.id]);
    expect(r.problems).toEqual(['見つからないフレーズがあります（nai）', '「ゴミ箱のフレーズ」はゴミ箱の中なので入れていません']);
  });

  it('view=practice：練習タブで一時移調した楽譜を使い、キーは移調した後のキー', async () => {
    const { store, a } = await setup();
    const from = referenceKeyOf(a.score).key;
    const view = transposeScore(a.score, { interval: intervalBetween(from, { tonic: { step: 'E', alter: -1 }, mode: 'major' }), octave: 0 }).score;
    const r = await loadPrintItems(store, [a.id], { practice: { phraseId: a.id, view } });
    expect(r.problems).toEqual([]);
    expect(r.items[0]).toMatchObject({ key: 'E♭', transposed: true });
    expect(r.items[0]!.score).toBe(view);
  });

  it('view=practice でも移調の状態が残っていなければ、元の楽譜で出してそのことを書く', async () => {
    const { store, a } = await setup();
    const r = await loadPrintItems(store, [a.id], { practice: { phraseId: null, view: null } });
    expect(r.items[0]).toMatchObject({ key: 'B♭', transposed: false });
    expect(r.problems[0]).toContain('移調の状態が残っていない');
  });

  it('PDFの名前：1件はタイトル（移調したらキーも）、複数は件数', async () => {
    const { store, a, b } = await setup();
    const one = await loadPrintItems(store, [a.id]);
    expect(printDocTitle(one.items)).toBe('Aのフレーズ');
    expect(printDocTitle([{ ...one.items[0]!, transposed: true, key: 'E♭' }])).toBe('Aのフレーズ（E♭）');
    const two = await loadPrintItems(store, [a.id, b.id]);
    expect(printDocTitle(two.items)).toBe('Jazz Phrase Lab 2件');
  });
});
