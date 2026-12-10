// Phase 5 M1：別名保存のときの習熟度（FR-TR-03、AT-36）。引き継ぐ（初期の選択、判断点2）／初期化する
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { saveTransposedCopy } from '../../../src/practice/transpose-view';
import { createLocalStore } from '../../../src/storage/local';
import { phrase } from '../storage/helpers';

async function setup(name: string) {
  const store = createLocalStore(name);
  const src = phrase('src', '2026-12-10T00:00:00.000Z');
  src.meta = { ...src.meta, performer: 'Parker', mastery: { '0': 'mastered', '10': 'learning' } };
  await store.save(src);
  return { store, src };
}

describe('別名保存の習熟度', () => {
  it('指定しなければ引き継ぐ（キーの印をそのまま写す）', async () => {
    const { store, src } = await setup('m1-copy-1');
    const made = await saveTransposedCopy(store, src, src.score, '写し', { newId: () => 'c1' });
    expect((await store.get(made.id))!.phrase.meta.mastery).toEqual({ '0': 'mastered', '10': 'learning' });
    store.close();
  });
  it('初期化する：写しは習熟度なし。元のフレーズは変わらない。他のメタデータは写す', async () => {
    const { store, src } = await setup('m1-copy-2');
    const made = await saveTransposedCopy(store, src, src.score, '写し', { newId: () => 'c2', mastery: 'reset' });
    const got = (await store.get(made.id))!.phrase;
    expect(got.meta.mastery).toBeUndefined();
    expect(got.meta.performer).toBe('Parker');
    expect((await store.get('src'))!.phrase.meta.mastery).toEqual({ '0': 'mastered', '10': 'learning' });
    store.close();
  });
});
