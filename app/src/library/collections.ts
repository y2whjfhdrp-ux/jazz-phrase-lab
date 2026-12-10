// コレクション（Phase 5 C1、設計§5.1）。フォルダの代わりに、1つのフレーズを複数のコレクションに入れ、並び順を持てる。
// コレクションは別の表を作らず、各フレーズの meta.collections（{ name, order }）に持つ（設計§1.1）。
// そのため「空のコレクション」はない（最初の1件を入れたときにでき、最後の1件を外すと消える）。
// 名前は大文字・小文字・全角半角の違いを同じに数える（タグと同じ fold）。見せる名前は最初に見つけた書き方。
// このファイルは計算だけ（画面・保存先を知らない）。保存は下の saveCollections で、1件ずつ store.save する。
import { Meta, type CollectionEntry, type Phrase, type PhraseStore } from '../storage/types';
import type { LibraryItem } from './phrases';
import { fold } from './search';

export const sameName = (a: string, b: string) => fold(a.trim()) === fold(b.trim());

export interface CollectionSummary {
  name: string;
  count: number;
}

/** フレーズが入っているコレクション（入っていなければ空） */
export const entriesOf = (meta: Meta): CollectionEntry[] => meta.collections ?? [];

const entryIn = (item: { meta: Meta }, name: string) => entriesOf(item.meta).find((e) => sameName(e.name, name));

/** コレクションの一覧（名前・件数）。名前の順（日本語の辞書順） */
export function collectionsOf(items: LibraryItem[]): CollectionSummary[] {
  const m = new Map<string, CollectionSummary>();
  for (const it of items) {
    const seen = new Set<string>();
    for (const e of entriesOf(it.meta)) {
      const k = fold(e.name.trim());
      if (!k || seen.has(k)) continue;
      seen.add(k);
      const s = m.get(k);
      if (s) s.count++;
      else m.set(k, { name: e.name.trim(), count: 1 });
    }
  }
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, 'ja'));
}

export interface Member {
  item: LibraryItem;
  order: number;
}

/** コレクションの中身を並び順で（同じ順番の数なら名前・idの順） */
export function membersOf(items: LibraryItem[], name: string): Member[] {
  const out: Member[] = [];
  for (const item of items) {
    const e = entryIn(item, name);
    if (e) out.push({ item, order: e.order });
  }
  return out.sort((a, b) => a.order - b.order || a.item.title.localeCompare(b.item.title, 'ja') || (a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0));
}

/** 既にあるコレクションと書き方だけ違う名前なら、既にある方の書き方にそろえる（同じコレクションが2通りの書き方にならないように） */
export function canonicalName(items: LibraryItem[], name: string): string {
  const n = name.trim();
  for (const it of items) for (const e of entriesOf(it.meta)) if (sameName(e.name, n)) return e.name.trim();
  return n;
}

/** 最後に足すときの順番の数（今の一番大きいもの＋1。空なら1）。except のidは数えない */
export function nextOrder(items: LibraryItem[], name: string, except?: string): number {
  let max = 0;
  for (const it of items) {
    if (it.id === except) continue;
    const e = entryIn(it, name);
    if (e && e.order > max) max = e.order;
  }
  return Math.floor(max) + 1;
}

/** コレクションに入れる（もう入っていれば変えない）。新しく入れたら最後（order） */
export function addEntry(entries: CollectionEntry[], name: string, order: number): CollectionEntry[] {
  const n = name.trim();
  if (!n || entries.some((e) => sameName(e.name, n))) return entries;
  return [...entries, { name: n, order }];
}

/** コレクションから外す */
export const removeEntry = (entries: CollectionEntry[], name: string): CollectionEntry[] => entries.filter((e) => !sameName(e.name, name));

/**
 * 情報パネルの欄（名前だけの並び）から、新しい meta.collections を作る。
 * 残った名前は今の順番の数のまま、新しい名前はそのコレクションの最後に入れる
 */
export function withNames(entries: CollectionEntry[], names: string[], items: LibraryItem[], self: string): CollectionEntry[] {
  let next = entries.filter((e) => names.some((n) => sameName(n, e.name)));
  for (const n of names) next = addEntry(next, canonicalName(items, n), nextOrder(items, n, self));
  return next;
}

/** 1件の新しい順番の数 */
export interface OrderChange {
  id: string;
  order: number;
}

/**
 * 並べ替え：members の index 番目を1つ上（dir=-1）か下（+1）へ。
 * ふつうは動かす1件だけを、新しい前後の真ん中の数にする（同期が1件ですむ）。
 * 前後の数が同じなどで間に入らないときだけ、全部を1, 2, 3… に振り直す
 */
export function moveMember(members: Member[], index: number, dir: -1 | 1): OrderChange[] {
  const to = index + dir;
  if (index < 0 || index >= members.length || to < 0 || to >= members.length) return [];
  const rest = members.filter((_, i) => i !== index);
  const before = rest[to - 1]?.order;
  const after = rest[to]?.order;
  const order = before === undefined ? after! - 1 : after === undefined ? before + 1 : (before + after) / 2;
  const fits = (before === undefined || before < order) && (after === undefined || order < after) && Number.isFinite(order);
  if (fits) return [{ id: members[index]!.item.id, order }];
  const moved = [...rest.slice(0, to), members[index]!, ...rest.slice(to)];
  return moved.map((m, i) => ({ id: m.item.id, order: i + 1 })).filter((c, i) => moved[i]!.order !== c.order);
}

/**
 * 名前を変える。to がほかのコレクションとして既にあれば「まとめる」（to の後ろに、元の並び順で続ける）。
 * 返り値：書き直す各フレーズの新しい meta.collections
 */
export function renamePlan(items: LibraryItem[], from: string, to: string): Map<string, CollectionEntry[]> {
  const t = to.trim();
  const plan = new Map<string, CollectionEntry[]>();
  if (!t || sameName(from, t) && from.trim() === t) return plan;
  const merging = !sameName(from, t) && items.some((it) => entryIn(it, t));
  let base = merging ? nextOrder(items, t) - 1 : 0;
  for (const m of membersOf(items, from)) {
    const entries = entriesOf(m.item.meta);
    const has = merging ? entries.find((e) => sameName(e.name, t)) : undefined;
    const kept = entries.filter((e) => !sameName(e.name, from) && !sameName(e.name, t));
    const order = has ? has.order : merging ? ++base : m.order;
    // まとめる先の書き方の名前にそろえる（まとめないときは新しい名前）
    const name = has ? has.name : merging ? (collectionsOf(items).find((c) => sameName(c.name, t))?.name ?? t) : t;
    plan.set(m.item.id, [...kept, { name, order }]);
  }
  return plan;
}

/** 名前を変えると、ほかのコレクションとまとめることになるか */
export const wouldMerge = (items: LibraryItem[], from: string, to: string) => !sameName(from, to) && items.some((it) => entryIn(it, to));

export interface Deps {
  now?: () => Date;
}

/**
 * 1件の meta.collections を書き換えて保存する。読むだけ・壊れたフレーズは理由つきで断る。
 * 保存の前に Meta の検査を通す（Interfaces.md「Phase 5の境目」：形を破った値を書かない）。中身が同じなら保存しない
 */
export async function saveCollections(
  store: PhraseStore,
  id: string,
  change: (entries: CollectionEntry[]) => CollectionEntry[],
  deps: Deps = {},
): Promise<Phrase | null> {
  const loaded = await store.get(id);
  if (!loaded) throw new Error('フレーズが見つかりません');
  if (loaded.readOnly) throw new Error(`「${loaded.phrase.title}」は新しい版のアプリで保存されたので変えられません`);
  const p = loaded.phrase;
  const before = entriesOf(p.meta);
  const after = change(before);
  if (JSON.stringify(after) === JSON.stringify(before)) return null;
  const meta = Meta.parse({ ...p.meta, collections: after });
  if (!after.length) delete meta.collections;
  return store.save({ ...p, meta, updatedAt: (deps.now ?? (() => new Date()))().toISOString() });
}

/** 複数のフレーズを同じコレクションに入れる（渡した順に最後へ）。入れた件数を返す */
export async function addMany(store: PhraseStore, items: LibraryItem[], ids: string[], name: string, deps: Deps = {}): Promise<number> {
  const shown = canonicalName(items, name);
  let order = nextOrder(items, name);
  let n = 0;
  for (const id of ids) {
    const saved = await saveCollections(store, id, (es) => addEntry(es, shown, order), deps);
    if (saved) {
      n++;
      order++;
    }
  }
  return n;
}

// ---- 「順に開く」（開いたフレーズの上に前へ・次へ）。このタブの中だけ覚える（同期しない） ----

export interface Walk {
  name: string;
  ids: string[];
}

const WALK_KEY = 'jpl.walk.v1';

export function saveWalk(w: Walk | null, storage: Storage | undefined = globalThis.sessionStorage) {
  try {
    if (w) storage?.setItem(WALK_KEY, JSON.stringify(w));
    else storage?.removeItem(WALK_KEY);
  } catch {
    /* 覚えられなくても困らない */
  }
}

export function loadWalk(storage: Storage | undefined = globalThis.sessionStorage): Walk | null {
  try {
    const v = JSON.parse(storage?.getItem(WALK_KEY) ?? 'null') as unknown;
    if (v && typeof v === 'object' && typeof (v as Walk).name === 'string' && Array.isArray((v as Walk).ids) && (v as Walk).ids.every((x) => typeof x === 'string'))
      return { name: (v as Walk).name, ids: (v as Walk).ids };
  } catch {
    /* 壊れていたら無いことにする */
  }
  return null;
}

/** 今のフレーズの位置と前後（いなければ null） */
export function walkAt(w: Walk | null, id: string): { index: number; count: number; prev: string | null; next: string | null } | null {
  if (!w) return null;
  const i = w.ids.indexOf(id);
  if (i < 0) return null;
  return { index: i, count: w.ids.length, prev: w.ids[i - 1] ?? null, next: w.ids[i + 1] ?? null };
}

// ---- 一覧の見せ方（一覧に戻ったとき前の見せ方に戻す：判断点⑤）。このタブの中だけ ----

export interface LibraryPlace {
  view: 'all' | 'collections' | 'groups';
  /** コレクションの画面で開いていたコレクションの名前 */
  open: string | null;
}

const PLACE_KEY = 'jpl.library.place.v1';

export function loadPlace(storage: Storage | undefined = globalThis.sessionStorage): LibraryPlace {
  try {
    const v = JSON.parse(storage?.getItem(PLACE_KEY) ?? 'null') as Partial<LibraryPlace> | null;
    if (v && (v.view === 'all' || v.view === 'collections' || v.view === 'groups')) return { view: v.view, open: typeof v.open === 'string' ? v.open : null };
  } catch {
    /* 無いことにする */
  }
  return { view: 'all', open: null };
}

export function savePlace(p: LibraryPlace, storage: Storage | undefined = globalThis.sessionStorage) {
  try {
    storage?.setItem(PLACE_KEY, JSON.stringify(p));
  } catch {
    /* 覚えられなくても困らない */
  }
}
