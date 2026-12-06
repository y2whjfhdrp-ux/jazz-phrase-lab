// 端末の保存（版2）：保存→読み込みで同じ楽譜、一覧用の要約（heads）、ゴミ箱、読むだけ、Phase 1のDBからの引っ越し、変更の知らせ。
// IndexedDBは fake-indexeddb（Node.jsで動く偽物）で代用する。
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { parseScore } from '../../../src/core/model/check';
import { BrokenPhraseError, ReadOnlyError, createLocalStore } from '../../../src/storage/local';
import { FIXTURE_NAMES, loadFixture } from '../core/fixtures';
import { loadStored, phrase, putRaw } from './helpers';

let n = 0;
const stores: { close(): void }[] = [];
const open = (legacy: string | null = null) => {
  const name = `test-${++n}`;
  const s = createLocalStore(name, { legacy });
  stores.push(s);
  return Object.assign(s, { dbName: name });
};
afterEach(() => stores.splice(0).forEach((s) => s.close()));

describe('端末の保存（PhraseStore 版2）', () => {
  it('POC-04の譜例X01〜X05を保存して読むと、まったく同じ楽譜に戻る', async () => {
    const store = open();
    for (const name of FIXTURE_NAMES) {
      const r = parseScore(loadFixture(name));
      if (!r.ok) throw new Error(name);
      await store.save(phrase(name, '2026-12-04T01:00:00.000Z', r.score));
      expect((await store.get(name))?.phrase.score).toEqual(r.score);
    }
  });

  it('一覧用の要約（heads）は新しい順・同じidは上書き。保存すると送信待ち、コード進行は楽譜から', async () => {
    const store = open();
    await store.save(phrase('a', '2026-12-04T01:00:00.000Z'));
    await store.save(phrase('b', '2026-12-04T02:00:00.000Z'));
    const x = parseScore(loadFixture('X04'));
    if (!x.ok) throw new Error('X04');
    // 手で入れたコード進行は保存のときに楽譜から作り直す
    const saved = await store.save({ ...phrase('a', '2026-12-04T03:00:00.000Z', x.score), title: '直した名前', meta: { ...phrase('a', '').meta, progression: '手で書いた' } });
    expect(saved.meta.progression).toBe('C△7 D-7 G7(♭9) F♯m7♭5 B♭7(♯11) E♭/G C6 Csus4 Cdim7');
    const heads = await store.heads();
    expect(heads.map((h) => [h.id, h.title, h.sync, h.readOnly])).toEqual([
      ['a', '直した名前', 'pending', false],
      ['b', 'フレーズ b', 'pending', false],
    ]);
    expect(heads[0]!.meta.progression).toBe(saved.meta.progression);
    expect(heads[0]).not.toHaveProperty('score');
  });

  it('ゴミ箱に入れる・戻す：中身は残り、要約に印が付く', async () => {
    const store = open();
    await store.save(phrase('a', '2026-12-04T01:00:00.000Z'));
    await store.trash('a');
    expect((await store.heads())[0]).toMatchObject({ id: 'a', deleted: true });
    expect((await store.get('a'))?.phrase.deleted).toBe(true);
    await store.restore('a');
    expect((await store.heads())[0]).toMatchObject({ id: 'a', deleted: false });
    // 無いidは何もしない
    await store.trash('nothing');
  });

  it('日本語の名前もそのまま戻る。知らない項目は保存し直しても消えない', async () => {
    const store = open();
    const p = { ...phrase('jp', '2026-12-04T01:00:00.000Z'), title: '枯葉 ♭9のフレーズ', practice: { last: 'x' } };
    await store.save(p);
    const got = (await store.get('jp'))!.phrase;
    expect(got.title).toBe('枯葉 ♭9のフレーズ');
    await store.save({ ...got, title: '直した' });
    expect((await store.get('jp'))!.phrase['practice']).toEqual({ last: 'x' });
  });

  it('約束を破る楽譜は保存しない・壊れた保存データは理由つきで断り、一覧に理由が出る', async () => {
    const store = open();
    const bad = phrase('x', '2026-12-04T01:00:00.000Z');
    await expect(store.save({ ...bad, score: { ...bad.score, version: 2 } as never })).rejects.toThrow();
    await expect(store.save({ ...bad, score: { ...bad.score, events: [] } })).rejects.toThrow('楽譜の約束');
    await expect(store.save({ ...bad, schema: 1 })).rejects.toThrow();
    await store.ready;
    await putRaw(store.dbName, 'phrases', [{ ...bad, score: { ...bad.score, events: [] } }]);
    await expect(store.get('x')).rejects.toBeInstanceOf(BrokenPhraseError);
  });

  it('新しい版のデータは「読むだけ」：開けて楽譜が見られ、上書き・ゴミ箱は断る', async () => {
    const store = open();
    const newer: Record<string, any> = { ...loadStored(2), id: 'new', schema: 3, meta: { mood: '新しい形' }, extra: [1, 2] };
    await store.ready;
    await putRaw(store.dbName, 'phrases', [newer]);
    await putRaw(store.dbName, 'heads', [{ id: 'new', updatedAt: newer.updatedAt }]);
    const got = await store.get('new');
    expect(got?.readOnly).toBe(true);
    expect(got?.phrase.score).toEqual(newer.score);
    expect(got?.phrase.title).toBe(newer.title);
    await expect(store.save({ ...got!.phrase, schema: 2 })).rejects.toBeInstanceOf(ReadOnlyError);
    await expect(store.trash('new')).rejects.toBeInstanceOf(ReadOnlyError);
    // 中身はそのまま（知らない項目も残っている）
    expect((await store.get('new'))?.phrase['extra']).toEqual([1, 2]);
  });

  it('Phase 1のDBから版2に読み替えて写す。元のDBは書き換えない。2回目は写さない', async () => {
    const legacy = `legacy-${++n}`;
    const v1 = loadStored(1);
    const broken = { id: 'bad', title: '壊れた', score: { nope: 1 }, createdAt: '2026-12-05T01:00:00.000Z', updatedAt: '2026-12-05T03:00:00.000Z' };
    await putRaw(legacy, 'phrases', [v1, broken], 1);
    const store = open(legacy);
    const heads = await store.heads();
    expect(heads.map((h) => [h.id, h.schema, !!h.problem])).toEqual([
      ['bad', 1, true],
      [v1.id, 2, false],
    ]);
    expect((await store.get(v1.id))?.phrase.schema).toBe(2);
    await expect(store.get('bad')).rejects.toBeInstanceOf(BrokenPhraseError);
    // 壊れたものもゴミ箱には入れられる
    await store.trash('bad');
    expect((await store.heads()).find((h) => h.id === 'bad')?.deleted).toBe(true);

    // 元のDBはそのまま（版1の形のまま、2件）
    const { default: Dexie } = await import('dexie');
    const old = new Dexie(legacy);
    await old.open();
    expect(old.verno).toBe(1);
    expect(await old.table('phrases').toArray()).toEqual([v1, broken]);
    // 元のDBに足しても、2回目は写さない（引っ越しは1回だけ）
    await old.table('phrases').put({ ...v1, id: 'later' });
    old.close();
    store.close();
    const again = createLocalStore(store.dbName, { legacy });
    stores.push(again);
    expect((await again.heads()).map((h) => h.id)).not.toContain('later');
  });

  it('Phase 1のDBがなければ何もしない', async () => {
    const store = open(`none-${++n}`);
    expect(await store.heads()).toEqual([]);
  });

  it('外からの変更の知らせ：別の窓口（別のタブの代わり）で保存・ゴミ箱に入れると届く', async () => {
    const a = open();
    const b = createLocalStore(a.dbName, { legacy: null });
    stores.push(b);
    await a.save(phrase('p', '2026-12-04T01:00:00.000Z'));
    const one: number[] = [];
    const all: number[] = [];
    const stop1 = a.subscribe('p', () => one.push(1));
    const stop2 = a.subscribe(null, () => all.push(1));
    await new Promise((r) => setTimeout(r, 50));
    await b.save({ ...phrase('p', '2026-12-04T02:00:00.000Z'), title: '別のタブで直した' });
    await b.save(phrase('q', '2026-12-04T03:00:00.000Z'));
    await new Promise((r) => setTimeout(r, 100));
    expect(one.length).toBeGreaterThanOrEqual(1);
    expect(all.length).toBeGreaterThanOrEqual(2);
    stop1();
    stop2();
    const before = one.length;
    await b.save({ ...phrase('p', '2026-12-04T04:00:00.000Z'), title: 'もう一度' });
    await new Promise((r) => setTimeout(r, 100));
    expect(one.length).toBe(before);
  });

  it('同期・競合はまだつないでいない（F1・G1・G2で中身を書く）', async () => {
    const store = open();
    expect(await store.status()).toEqual({ kind: 'local' });
    expect(await store.conflicts('a')).toEqual([]);
    await expect(store.resolve('c', 'current', 1)).rejects.toThrow('ログインしていない');
  });
});
