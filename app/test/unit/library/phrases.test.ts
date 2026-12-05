// D1 簡易ライブラリ：新規作成（拍子・調号・音部記号・弱起・小節数）・複製・一覧・壊れたデータ
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';
import { checkScore } from '../../../src/core/model/check';
import { DEFAULT_NEW, buildScore, createPhrase, duplicatePhrase, listPhrases } from '../../../src/library/phrases';
import { parseRoute, hrefOf } from '../../../src/library/route';
import { createLocalStore, headOf } from '../../../src/storage/local';
import { putRaw } from '../storage/helpers';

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

  it('複製は「〇〇のコピー」で楽譜はそのまま、一覧のいちばん上。ゴミ箱に入れると一覧から消える', async () => {
    const store = createLocalStore(`lib-${++n}`);
    const deps = { now: clock(), newId: ids() };
    const a = await createPhrase(store, { ...DEFAULT_NEW, title: 'II-V', time: '6/8', pickup: 480 }, deps);
    await createPhrase(store, { ...DEFAULT_NEW, title: 'Other' }, deps);
    const c = await duplicatePhrase(store, a.id, deps);
    expect(c.id).not.toBe(a.id);
    expect(c.title).toBe('II-Vのコピー');
    expect((await store.get(c.id))?.phrase.score).toEqual(a.score);
    expect((await listPhrases(store)).map((p) => p.title)).toEqual(['II-Vのコピー', 'Other', 'II-V']);
    await store.trash(a.id);
    expect((await listPhrases(store)).map((p) => p.title)).toEqual(['II-Vのコピー', 'Other']);
  });

  it('読めないデータは理由つき・新しい版のデータは読むだけで一覧に出る。どちらも複製できない', async () => {
    const legacy = `lib-old-${++n}`;
    // Phase 1のDBに壊れたデータ（楽譜の小節がない）を置いておき、引っ越しで写す
    const old = new Dexie(legacy);
    old.version(1).stores({ phrases: 'id, updatedAt' });
    await old.table('phrases').put({ id: 'bad', title: '壊れた', score: { nope: 1 }, createdAt: '2026-12-05T01:00:00.000Z', updatedAt: '2026-12-05T01:00:00.000Z' });
    old.close();
    const store = createLocalStore(`lib-${++n}`, { legacy });
    const ok = await createPhrase(store, { ...DEFAULT_NEW, title: 'OK' }, { newId: () => 'ok', now: () => new Date('2026-12-05T00:00:00Z') });
    await putRaw(`lib-${n}`, 'phrases', [{ ...ok, id: 'new', title: '新しい版', schema: 9, updatedAt: '2026-12-05T02:00:00.000Z' }]);
    await putRaw(`lib-${n}`, 'heads', [{ ...headOf({ ...ok, id: 'new', title: '新しい版', schema: 9, updatedAt: '2026-12-05T02:00:00.000Z' }) }]);
    const list = await listPhrases(store);
    expect(list.map((p) => [p.title, !!p.problem, p.readOnly])).toEqual([
      ['新しい版', false, true],
      ['壊れた', true, false],
      ['OK', false, false],
    ]);
    await expect(duplicatePhrase(store, 'bad')).rejects.toThrow();
    await expect(duplicatePhrase(store, 'new')).rejects.toThrow('複製できません');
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
  it('Phase 2の画面もURLで行き来できる（知らないURLは一覧）', () => {
    for (const r of [{ name: 'login' }, { name: 'trash' }, { name: 'settings' }, { name: 'selftest' }, { name: 'conflict', id: 'a/b' }] as const)
      expect(parseRoute(hrefOf(r))).toEqual(r);
    expect(hrefOf({ name: 'conflict', id: 'x' })).toBe('#/phrase/x/conflict');
    expect(parseRoute('#/unknown')).toEqual({ name: 'library' });
  });
});
