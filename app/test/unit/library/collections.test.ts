// Phase 5 C1 コレクション：一覧・中身の並び・入れる/外す・並べ替え（1件だけ書き換え）・名前の変更とまとめ・保存・順に開く
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
  addEntry,
  addMany,
  collectionsOf,
  loadPlace,
  loadWalk,
  membersOf,
  moveMember,
  nextOrder,
  removeEntry,
  renamePlan,
  saveCollections,
  savePlace,
  saveWalk,
  walkAt,
  withNames,
  wouldMerge,
} from '../../../src/library/collections';
import { DEFAULT_NEW, createPhrase, listPhrases, type LibraryItem } from '../../../src/library/phrases';
import { createLocalStore } from '../../../src/storage/local';
import { emptyMeta, Meta, type CollectionEntry } from '../../../src/storage/types';

let n = 0;
function item(title: string, collections?: CollectionEntry[]): LibraryItem {
  n++;
  const t = new Date(Date.UTC(2026, 11, 1) + n * 60_000).toISOString();
  return { id: `p${n}`, schema: 2, title, meta: { ...emptyMeta(), ...(collections ? { collections } : {}) }, createdAt: t, updatedAt: t, deleted: false, sync: 'synced', readOnly: false };
}
const titles = (ms: { item: LibraryItem }[]) => ms.map((m) => m.item.title);

class MemStorage implements Storage {
  m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  clear() {
    this.m.clear();
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
}

describe('コレクションの一覧と中身', () => {
  const a = item('A', [{ name: 'バップ', order: 2 }, { name: 'Ballad', order: 1 }]);
  const b = item('B', [{ name: 'バップ', order: 1 }]);
  const c = item('C', [{ name: 'ballad', order: 0.5 }]);
  const d = item('D');
  const all = [a, b, c, d];

  it('名前・件数。大文字小文字・全角半角の違いは同じコレクション（見せる名前は最初の書き方）', () => {
    expect(collectionsOf(all)).toEqual([
      { name: 'Ballad', count: 2 },
      { name: 'バップ', count: 2 },
    ]);
    expect(collectionsOf([d])).toEqual([]);
  });

  it('中身は並び順（order の小さい順）', () => {
    expect(titles(membersOf(all, 'バップ'))).toEqual(['B', 'A']);
    expect(titles(membersOf(all, 'BALLAD'))).toEqual(['C', 'A']);
    expect(membersOf(all, 'ない')).toEqual([]);
  });

  it('同じ order なら名前の順', () => {
    const x = item('x', [{ name: 'S', order: 1 }]);
    const y = item('w', [{ name: 'S', order: 1 }]);
    expect(titles(membersOf([x, y], 'S'))).toEqual(['w', 'x']);
  });

  it('次に足す順番は最大＋1（空なら1）。自分は数えない', () => {
    expect(nextOrder(all, 'バップ')).toBe(3);
    expect(nextOrder(all, '新しい')).toBe(1);
    expect(nextOrder(all, 'バップ', a.id)).toBe(2);
  });
});

describe('入れる・外す', () => {
  it('入れる：もう入っていれば変えない。名前の前後の空白は取る。空の名前は入れない', () => {
    const es: CollectionEntry[] = [{ name: 'バップ', order: 1 }];
    expect(addEntry(es, ' Ballad ', 3)).toEqual([...es, { name: 'Ballad', order: 3 }]);
    expect(addEntry(es, 'ﾊﾞｯﾌﾟ', 3)).toBe(es);
    expect(addEntry(es, '  ', 3)).toBe(es);
  });
  it('外す', () => {
    expect(removeEntry([{ name: 'バップ', order: 1 }, { name: 'B', order: 2 }], 'b')).toEqual([{ name: 'バップ', order: 1 }]);
  });
  it('情報パネルの名前の並びから：残すものは順番そのまま、新しいものは最後へ', () => {
    const other = item('O', [{ name: '新', order: 4 }]);
    const me = item('M', [{ name: '旧', order: 7 }, { name: '残す', order: 2 }]);
    expect(withNames(me.meta.collections!, ['残す', '新'], [other, me], me.id)).toEqual([
      { name: '残す', order: 2 },
      { name: '新', order: 5 },
    ]);
  });
  it('既にあるコレクションと書き方だけ違う名前は、既にある書き方にそろえる', () => {
    const other = item('O', [{ name: 'Bop', order: 1 }]);
    const me = item('M');
    expect(withNames([], ['ＢＯＰ'], [other, me], me.id)).toEqual([{ name: 'Bop', order: 2 }]);
  });
});

describe('並べ替え', () => {
  const ms = (orders: number[]) => membersOf(orders.map((o, i) => item(`t${i}`, [{ name: 'S', order: o }])), 'S');

  it('ふつうは動かす1件だけ、新しい前後の真ん中の数にする', () => {
    const m = ms([1, 2, 3, 4]);
    expect(moveMember(m, 2, -1)).toEqual([{ id: m[2]!.item.id, order: 1.5 }]);
    expect(moveMember(m, 1, 1)).toEqual([{ id: m[1]!.item.id, order: 3.5 }]);
  });
  it('先頭へ・最後へは、端の数より1小さい・大きい', () => {
    const m = ms([1, 2, 3]);
    expect(moveMember(m, 1, -1)).toEqual([{ id: m[1]!.item.id, order: 0 }]);
    expect(moveMember(m, 1, 1)).toEqual([{ id: m[1]!.item.id, order: 4 }]);
  });
  it('端より外へは動かさない', () => {
    const m = ms([1, 2]);
    expect(moveMember(m, 0, -1)).toEqual([]);
    expect(moveMember(m, 1, 1)).toEqual([]);
  });
  it('前後が同じ数で間に入らないときは、全部を1,2,3…に振り直す（変わるものだけ）', () => {
    const m = ms([1, 1, 1]);
    const ch = moveMember(m, 2, -1);
    const byId = new Map(ch.map((c) => [c.id, c.order]));
    const after = m.map((x) => ({ t: x.item.title, o: byId.get(x.item.id) ?? x.order })).sort((p, q) => p.o - q.o);
    expect(after.map((x) => x.t)).toEqual([m[0]!.item.title, m[2]!.item.title, m[1]!.item.title]);
    expect(ch.find((c) => c.id === m[0]!.item.id)).toBeUndefined(); // 1のままのものは書かない
  });
  it('何度も間に入れても並びが崩れない（200回）', () => {
    let items = [1, 2, 3].map((o, i) => item(`r${i}`, [{ name: 'S', order: o }]));
    for (let k = 0; k < 200; k++) {
      const m = membersOf(items, 'S');
      const ch = moveMember(m, 2, -1);
      items = items.map((it) => {
        const c = ch.find((x) => x.id === it.id);
        return c ? { ...it, meta: { ...it.meta, collections: [{ name: 'S', order: c.order }] } } : it;
      });
    }
    // 1つ上へを偶数回（2→1→2…）くり返したので元の並び
    expect(titles(membersOf(items, 'S'))).toEqual(['r0', 'r1', 'r2']);
    expect(new Set(membersOf(items, 'S').map((m) => m.order)).size).toBe(3);
  });
});

describe('名前を変える', () => {
  it('ほかと重ならなければ、入っている全部の名前だけを変える（順番はそのまま）', () => {
    const a = item('A', [{ name: '旧', order: 2 }, { name: 'X', order: 1 }]);
    const b = item('B', [{ name: '旧', order: 1 }]);
    const c = item('C');
    const plan = renamePlan([a, b, c], '旧', '新');
    expect([...plan.keys()].sort()).toEqual([a.id, b.id].sort());
    expect(plan.get(a.id)).toEqual([{ name: 'X', order: 1 }, { name: '新', order: 2 }]);
    expect(plan.get(b.id)).toEqual([{ name: '新', order: 1 }]);
    expect(wouldMerge([a, b, c], '旧', '新')).toBe(false);
  });
  it('既にある名前なら「まとめる」：先にある方の後ろに元の並びで続ける。両方に入っていたら先の方の順番', () => {
    const t1 = item('T1', [{ name: 'Bop', order: 1 }]);
    const t2 = item('T2', [{ name: 'Bop', order: 2 }, { name: '旧', order: 5 }]);
    const f1 = item('F1', [{ name: '旧', order: 1 }]);
    const f2 = item('F2', [{ name: '旧', order: 3 }]);
    const all = [t1, t2, f1, f2];
    expect(wouldMerge(all, '旧', 'bop')).toBe(true);
    const plan = renamePlan(all, '旧', 'bop');
    expect(plan.get(t2.id)).toEqual([{ name: 'Bop', order: 2 }]);
    expect(plan.get(f1.id)).toEqual([{ name: 'Bop', order: 3 }]);
    expect(plan.get(f2.id)).toEqual([{ name: 'Bop', order: 4 }]);
    expect(plan.has(t1.id)).toBe(false);
  });
  it('同じ名前・空の名前は何もしない。大文字小文字だけの違いは書き方を変える', () => {
    const a = item('A', [{ name: 'bop', order: 1 }]);
    expect(renamePlan([a], 'bop', 'bop').size).toBe(0);
    expect(renamePlan([a], 'bop', '  ').size).toBe(0);
    expect(renamePlan([a], 'bop', 'Bop').get(a.id)).toEqual([{ name: 'Bop', order: 1 }]);
    expect(wouldMerge([a], 'bop', 'Bop')).toBe(false);
  });
});

describe('保存（1件ずつ store.save）', () => {
  const clock = () => {
    let t = Date.parse('2026-12-10T00:00:00Z');
    return () => new Date((t += 60_000));
  };

  it('入れる・外す：Metaの検査を通り、更新日時が進む。最後の1つを外すと項目ごと消す。中身が同じなら保存しない', async () => {
    const store = createLocalStore(`col-${++n}`);
    const now = clock();
    const p = await createPhrase(store, { ...DEFAULT_NEW, title: 'P' }, { now, newId: () => 'p' });
    const saved = await saveCollections(store, 'p', (es) => addEntry(es, 'バップ', 1), { now });
    expect(saved!.meta.collections).toEqual([{ name: 'バップ', order: 1 }]);
    expect(saved!.updatedAt > p.updatedAt).toBe(true);
    expect(Meta.safeParse(saved!.meta).success).toBe(true);
    expect(await saveCollections(store, 'p', (es) => addEntry(es, 'ﾊﾞｯﾌﾟ', 9), { now })).toBeNull();
    const gone = await saveCollections(store, 'p', (es) => removeEntry(es, 'バップ'), { now });
    expect(gone!.meta).not.toHaveProperty('collections');
    store.close();
  });

  it('形を破る値（空の名前）は保存しない', async () => {
    const store = createLocalStore(`col-${++n}`);
    await createPhrase(store, { ...DEFAULT_NEW, title: 'P' }, { newId: () => 'p' });
    await expect(saveCollections(store, 'p', () => [{ name: '', order: 1 }])).rejects.toThrow();
    expect((await store.get('p'))!.phrase.meta.collections).toBeUndefined();
    store.close();
  });

  it('複数を入れる：渡した順に最後へ。入っていたものは数えない', async () => {
    const store = createLocalStore(`col-${++n}`);
    let i = 0;
    for (const t of ['a', 'b', 'c']) await createPhrase(store, { ...DEFAULT_NEW, title: t }, { newId: () => `id${++i}` });
    await saveCollections(store, 'id2', (es) => addEntry(es, 'S', 1));
    const count = await addMany(store, await listPhrases(store), ['id3', 'id2', 'id1'], 's');
    expect(count).toBe(2);
    expect(titles(membersOf(await listPhrases(store), 'S'))).toEqual(['b', 'c', 'a']);
    expect(collectionsOf(await listPhrases(store))).toEqual([{ name: 'S', count: 3 }]);
    expect((await store.get('id3'))!.phrase.meta.collections).toEqual([{ name: 'S', order: 2 }]);
    store.close();
  });

  it('ないフレーズは理由つきで断る', async () => {
    const store = createLocalStore(`col-${++n}`);
    await expect(saveCollections(store, 'none', (es) => es)).rejects.toThrow('見つかりません');
    store.close();
  });
});

describe('順に開く・一覧の見せ方を覚える（このタブだけ）', () => {
  it('覚えて読み戻す。前後と位置', () => {
    const s = new MemStorage();
    expect(loadWalk(s)).toBeNull();
    saveWalk({ name: 'S', ids: ['a', 'b', 'c'] }, s);
    const w = loadWalk(s);
    expect(walkAt(w, 'a')).toEqual({ index: 0, count: 3, prev: null, next: 'b' });
    expect(walkAt(w, 'c')).toEqual({ index: 2, count: 3, prev: 'b', next: null });
    expect(walkAt(w, 'z')).toBeNull();
    saveWalk(null, s);
    expect(loadWalk(s)).toBeNull();
  });
  it('壊れた中身は無いことにする', () => {
    const s = new MemStorage();
    s.setItem('jpl.walk.v1', '{"name":1}');
    expect(loadWalk(s)).toBeNull();
    s.setItem('jpl.library.place.v1', 'x');
    expect(loadPlace(s)).toEqual({ view: 'all', open: null });
  });
  it('一覧の見せ方', () => {
    const s = new MemStorage();
    expect(loadPlace(s)).toEqual({ view: 'all', open: null });
    savePlace({ view: 'collections', open: 'S' }, s);
    expect(loadPlace(s)).toEqual({ view: 'collections', open: 'S' });
  });
});
