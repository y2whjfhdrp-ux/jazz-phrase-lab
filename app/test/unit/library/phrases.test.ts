// D1 簡易ライブラリ：新規作成（拍子・調号・音部記号・弱起・小節数）・複製・一覧・壊れたデータ
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';
import { checkScore } from '../../../src/core/model/check';
import { DEFAULT_NEW, buildScore, createPhrase, duplicatePhrase, listPhrases } from '../../../src/library/phrases';
import { parseRoute, hrefOf } from '../../../src/library/route';
import { createLocalStore } from '../../../src/storage/local';

let n = 0;
const clock = () => {
  let t = Date.parse('2026-12-05T00:00:00Z');
  return () => new Date((t += 60_000));
};
const ids = () => {
  let i = 0;
  return () => `id${++i}`;
};

describe('新規作成の楽譜（buildScore）', () => {
  it('最初の値は 4/4・ハ長調・ト音記号・弱起なし・4小節、全部休み', () => {
    const s = buildScore(DEFAULT_NEW);
    expect(s.measures.map((m) => m.time)).toEqual(['4/4', '4/4', '4/4', '4/4']);
    expect(s.keys).toEqual([{ measure: 0, fifths: 0 }]);
    expect(s.clef).toBe('treble');
    expect(s.events.every((e) => e.rest)).toBe(true);
    expect(checkScore(s)).toEqual([]);
  });

  it('3/4・♭3・ヘ音記号・弱起4分・8小節：弱起は小節数に入らない', () => {
    const s = buildScore({ ...DEFAULT_NEW, time: '3/4', fifths: -3, clef: 'bass', pickup: 960, measures: 8 });
    expect(s.measures).toHaveLength(9);
    expect(s.measures[0]).toMatchObject({ pickup: true, len: 960, time: '3/4' });
    expect(s.measures.filter((m) => !m.pickup)).toHaveLength(8);
    expect(s.clef).toBe('bass');
    expect(s.keys[0]?.fifths).toBe(-3);
    expect(checkScore(s)).toEqual([]);
  });

  it('7/8・16小節まで作れる。範囲の外は1〜16に収める', () => {
    expect(buildScore({ ...DEFAULT_NEW, time: '7/8', measures: 16 }).measures).toHaveLength(16);
    expect(buildScore({ ...DEFAULT_NEW, measures: 40 }).measures).toHaveLength(16);
    expect(buildScore({ ...DEFAULT_NEW, measures: 0 }).measures).toHaveLength(1);
  });
});

describe('一覧・作成・複製・削除', () => {
  it('作ると新しい順の一覧に出る。名前が空なら「無題のフレーズ」', async () => {
    const store = createLocalStore(`lib-${++n}`);
    const deps = { now: clock(), newId: ids() };
    await createPhrase(store, { ...DEFAULT_NEW, title: 'Blues in F' }, deps);
    await createPhrase(store, { ...DEFAULT_NEW, title: '   ' }, deps);
    expect((await listPhrases(store)).map((p) => p.title)).toEqual(['無題のフレーズ', 'Blues in F']);
  });

  it('複製は「〇〇のコピー」で楽譜はそのまま、一覧のいちばん上。削除すると消える', async () => {
    const store = createLocalStore(`lib-${++n}`);
    const deps = { now: clock(), newId: ids() };
    const a = await createPhrase(store, { ...DEFAULT_NEW, title: 'II-V', time: '6/8', pickup: 480 }, deps);
    await createPhrase(store, { ...DEFAULT_NEW, title: 'Other' }, deps);
    const c = await duplicatePhrase(store, a.id, deps);
    expect(c.id).not.toBe(a.id);
    expect(c.title).toBe('II-Vのコピー');
    expect((await store.get(c.id))?.score).toEqual(a.score);
    expect((await listPhrases(store)).map((p) => p.title)).toEqual(['II-Vのコピー', 'Other', 'II-V']);
    await store.remove(a.id);
    expect((await listPhrases(store)).map((p) => p.title)).toEqual(['II-Vのコピー', 'Other']);
  });

  it('読めないデータは一覧に理由つきで出る（ほかの行はふつうに出る）', async () => {
    const name = `lib-${++n}`;
    const store = createLocalStore(name);
    await createPhrase(store, { ...DEFAULT_NEW, title: 'OK' }, { newId: () => 'ok', now: () => new Date('2026-12-05T00:00:00Z') });
    // 壊れたデータを直接書き込む（楽譜の小節がない）
    const db = new Dexie(name);
    db.version(1).stores({ phrases: 'id, updatedAt' });
    await db.table('phrases').put({ id: 'bad', title: '壊れた', score: { nope: 1 }, createdAt: '2026-12-05T01:00:00.000Z', updatedAt: '2026-12-05T01:00:00.000Z' });
    db.close();
    const list = await listPhrases(store);
    expect(list.map((p) => [p.title, !!p.problem])).toEqual([
      ['壊れた', true],
      ['OK', false],
    ]);
    await expect(duplicatePhrase(store, 'bad')).rejects.toThrow();
  });
});

describe('画面の切り替え（URLの#）', () => {
  it('#/ と空は一覧、#/phrase/<id> は編集', () => {
    expect(parseRoute('')).toEqual({ name: 'library' });
    expect(parseRoute('#/')).toEqual({ name: 'library' });
    expect(parseRoute('#/phrase/abc-1')).toEqual({ name: 'phrase', id: 'abc-1' });
    expect(parseRoute(hrefOf({ name: 'phrase', id: 'a b' }))).toEqual({ name: 'phrase', id: 'a b' });
    expect(parseRoute('#/phrase/')).toEqual({ name: 'library' });
  });
});
