// 端末内の保存：保存→読み込みで同じ楽譜になる。IndexedDBは fake-indexeddb（Node.jsで動く偽物）で代用する。
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { BrokenPhraseError, createLocalStore } from '../../../src/storage/local';
import type { Phrase } from '../../../src/storage/types';
import { FIXTURE_NAMES, emptyScore, loadFixture } from '../core/fixtures';
import { parseScore } from '../../../src/core/model/check';

let n = 0;
const stores: { close(): void }[] = [];
const open = () => {
  const s = createLocalStore(`test-${++n}`);
  stores.push(s);
  return s;
};
afterEach(() => stores.splice(0).forEach((s) => s.close()));

const phrase = (id: string, updatedAt: string, score = emptyScore()): Phrase => ({
  id, title: `フレーズ ${id}`, score, createdAt: '2026-12-04T00:00:00.000Z', updatedAt,
});

describe('端末内の保存（PhraseStore）', () => {
  it('POC-04の譜例X01〜X05を保存して読むと、まったく同じ楽譜に戻る', async () => {
    const store = open();
    for (const name of FIXTURE_NAMES) {
      const r = parseScore(loadFixture(name));
      if (!r.ok) throw new Error(name);
      await store.save(phrase(name, '2026-12-04T01:00:00.000Z', r.score));
      expect((await store.get(name))?.score).toEqual(r.score);
    }
  });
  it('一覧は新しい順。同じidは上書き。消せる', async () => {
    const store = open();
    await store.save(phrase('a', '2026-12-04T01:00:00.000Z'));
    await store.save(phrase('b', '2026-12-04T02:00:00.000Z'));
    await store.save({ ...phrase('a', '2026-12-04T03:00:00.000Z'), title: '直した名前' });
    expect(await store.list()).toEqual([
      { id: 'a', title: '直した名前', updatedAt: '2026-12-04T03:00:00.000Z' },
      { id: 'b', title: 'フレーズ b', updatedAt: '2026-12-04T02:00:00.000Z' },
    ]);
    await store.remove('a');
    expect((await store.list()).map((p) => p.id)).toEqual(['b']);
    expect(await store.get('a')).toBeUndefined();
  });
  it('日本語の名前もそのまま戻る', async () => {
    const store = open();
    await store.save({ ...phrase('jp', '2026-12-04T01:00:00.000Z'), title: '枯葉 ♭9のフレーズ' });
    expect((await store.get('jp'))?.title).toBe('枯葉 ♭9のフレーズ');
  });
  it('約束を破る楽譜は保存しない・壊れた保存データは理由つきで断る', async () => {
    const store = open();
    const bad = phrase('x', '2026-12-04T01:00:00.000Z');
    await expect(store.save({ ...bad, score: { ...bad.score, version: 2 } as never })).rejects.toThrow();
    // 形は正しいが中身の約束を破る（音符が小節を埋めていない）データを、直接書き込んで読む
    const broken = { ...bad, score: { ...bad.score, events: [] } };
    const { default: Dexie } = await import('dexie');
    const raw = new Dexie(`test-${n}`);
    raw.version(1).stores({ phrases: 'id, updatedAt' });
    await raw.table('phrases').put(broken);
    raw.close();
    await expect(store.get('x')).rejects.toBeInstanceOf(BrokenPhraseError);
  });
});
