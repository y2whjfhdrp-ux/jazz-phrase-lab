// L2 検索・絞り込み・並べ替え（Phase 2設計§5.2）。画面を持たない計算だけの部品。
// 一覧用の要約（heads）だけを端末のメモリーに持って探す（楽譜は読まない）。5,000件で0.5秒以内（NFR-P03）。
// 決まったこと（2026-12-07 了解）：
//  - 部分一致。空白で区切った語は「すべて含む」。全角・半角、大文字・小文字は同じ扱い。ひらがなとカタカナは区別する
//  - コードは書き方の違いを無視して種類で比べる（Dm7＝D-7＝Dmi7、C△7＝Cmaj7）。A4のコード読み取り（parseChord）を使う
//  - 絞り込み（タグ・演奏者・スケール・技法）は、複数選ぶと「すべて含む」
import { parseChord, type ChordBody } from '../core/chord/parse';
import { masteryCounts, matchesMastery, type MasteryFilter } from '../practice/mastery';
import type { LibraryItem } from './phrases';

export type SortKey = 'updated' | 'created' | 'title' | 'performer' | 'mastered';
export const SORT_LABEL: Record<SortKey, string> = {
  updated: '更新日',
  created: '登録日',
  title: '名前',
  performer: '演奏者',
  /** Phase 5 M1：習得済みのキーの数（多い順） */
  mastered: '習得済みの数',
};

/** 絞り込みに使える項目 */
export type FacetKey = 'tags' | 'performer' | 'scales' | 'techniques';
export const FACET_LABEL: Record<FacetKey, string> = {
  tags: 'タグ',
  performer: '演奏者',
  scales: 'スケール',
  techniques: '技法',
};
export const FACETS: FacetKey[] = ['tags', 'performer', 'scales', 'techniques'];

export interface Query {
  text: string;
  /** 選んだ絞り込み（項目ごとに、選んだ値の並び） */
  filters: Record<FacetKey, string[]>;
  /** Phase 5 M1：習熟度の絞り込み（null＝絞り込まない） */
  mastery: MasteryFilter | null;
  sort: SortKey;
}

export const emptyQuery = (): Query => ({ text: '', filters: { tags: [], performer: [], scales: [], techniques: [] }, mastery: null, sort: 'updated' });

/** 条件が何もない（並べ替えだけは数えない） */
export const isEmptyQuery = (q: Query) => !q.text.trim() && FACETS.every((k) => q.filters[k].length === 0) && !q.mastery;

/** 比べるための形：全角→半角（NFKC）、小文字。ひらがなとカタカナはそのまま */
export const fold = (s: string) => s.normalize('NFKC').toLowerCase();

/** コードの「種類」を表す文字（書き方の違い：m と - 、maj7 と △7 などは消える）。コードとして読めなければ undefined */
export function chordKey(text: string): string | undefined {
  const r = parseChord(text);
  if (!r.ok) return undefined;
  return keyOf(r.chord);
}
function keyOf(c: ChordBody): string {
  const degrees = (c.degrees ?? [])
    .map((d) => `${d.type ?? ''}${d.alter}:${d.value}`)
    .sort()
    .join(',');
  const bass = c.bass ? `/${c.bass.step}${c.bass.alter}` : '';
  return `${c.root.step}${c.root.alter}|${c.kind}|${degrees}${bass}`;
}

/** 1件分の、探すための下ごしらえ */
interface Prepared {
  /** 名前・演奏者・出典曲・アルバム・タグ・スケール・技法をつないだ文字（比べるための形） */
  text: string;
  /** コード進行の文字（比べるための形）。コードとして読めない語だけをここで探す */
  progression: string;
  /** コード進行のコードの種類 */
  chords: Set<string>;
  facets: Record<FacetKey, Set<string>>;
}

/** 下ごしらえの覚え（id＋更新日時が同じなら作り直さない）。コードを読む手間を毎回かけないため */
const cache = new Map<string, Prepared>();
const CACHE_MAX = 20000;

function prepare(it: LibraryItem): Prepared {
  const key = `${it.id}|${it.updatedAt}|${it.title}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const m = it.meta;
  const words = [it.title, m.performer, m.song, m.album, ...m.tags, ...m.scales, ...m.techniques];
  const chords = new Set<string>();
  for (const t of m.progression.split(/\s+/)) {
    if (!t) continue;
    const k = chordKey(t);
    if (k) chords.add(k);
  }
  const set = (xs: string[]) => new Set(xs.map(fold).filter(Boolean));
  const p: Prepared = {
    text: fold(words.join('\n')),
    progression: fold(m.progression),
    chords,
    facets: { tags: set(m.tags), performer: set([m.performer]), scales: set(m.scales), techniques: set(m.techniques) },
  };
  if (cache.size >= CACHE_MAX) cache.clear();
  cache.set(key, p);
  return p;
}

/** 検索欄の語（空白区切り）。コードとして読める語は、コードの種類も持つ */
interface Word {
  text: string;
  chord?: string;
}
function words(text: string): Word[] {
  return fold(text)
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => ({ text: w, chord: chordKeyOfWord(w) }));
}
/** 検索の語をコードとして読む。小文字で打っても読めるように根音だけ大文字にして試す（例：dm7 → Dm7） */
function chordKeyOfWord(w: string): string | undefined {
  if (!/^[a-g]/i.test(w)) return undefined;
  return chordKey(w[0]!.toUpperCase() + w.slice(1)) ?? chordKey(w);
}

/** 1件が条件に当てはまるか */
function matches(p: Prepared, ws: Word[], filters: Record<FacetKey, string[]>): boolean {
  for (const k of FACETS) {
    for (const v of filters[k]) if (!p.facets[k].has(fold(v))) return false;
  }
  // コードとして読める語は、コード進行では種類で比べる（「D-7」で「D-7♭5」に当たらないように）
  return ws.every((w) => p.text.includes(w.text) || (w.chord !== undefined ? p.chords.has(w.chord) : p.progression.includes(w.text)));
}

const collator = new Intl.Collator('ja', { numeric: true, sensitivity: 'base' });

function sorter(sort: SortKey): (a: LibraryItem, b: LibraryItem) => number {
  const newer = (a: LibraryItem, b: LibraryItem) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0);
  switch (sort) {
    case 'updated':
      return newer;
    case 'created':
      return (a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : newer(a, b));
    case 'title':
      return (a, b) => collator.compare(a.title, b.title) || newer(a, b);
    case 'mastered': {
      // 習得済みの多い順（同じ数なら更新日の新しい順）
      const count = (x: LibraryItem) => masteryCounts(x.meta.mastery).mastered;
      return (a, b) => count(b) - count(a) || newer(a, b);
    }
    case 'performer':
      // 演奏者が空のものは後ろ
      return (a, b) => {
        const x = a.meta.performer.trim();
        const y = b.meta.performer.trim();
        if (!x !== !y) return x ? -1 : 1;
        return collator.compare(x, y) || newer(a, b);
      };
  }
}

/** 条件に当てはまるものを、並べ替えて返す（元の並びは変えない） */
export function search(items: LibraryItem[], q: Query): LibraryItem[] {
  const ws = words(q.text);
  const m = q.mastery;
  const out = isEmptyQuery(q)
    ? items.slice()
    : items.filter((it) => (!m || matchesMastery(it.meta.mastery, m)) && matches(prepare(it), ws, q.filters));
  return out.sort(sorter(q.sort));
}

/** 絞り込み・候補に出す値（使われている数の多い順）。書き方（大文字・小文字・全角半角）の違いは1つにまとめ、最初に見つけた書き方で出す */
export function facetValues(items: LibraryItem[], key: FacetKey): { value: string; count: number }[] {
  const found = new Map<string, { value: string; count: number }>();
  for (const it of items) {
    const vs = key === 'performer' ? [it.meta.performer] : it.meta[key];
    const seen = new Set<string>();
    for (const raw of vs) {
      const v = raw.trim();
      const k = fold(v);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      const f = found.get(k);
      if (f) f.count++;
      else found.set(k, { value: v, count: 1 });
    }
  }
  return [...found.values()].sort((a, b) => b.count - a.count || collator.compare(a.value, b.value));
}
