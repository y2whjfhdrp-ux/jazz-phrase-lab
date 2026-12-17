// まとめて見る（Phase 5 C2、設計§5.2）。一覧のフレーズを「コード進行の形・演奏者・出典曲」でまとめる。見るだけで保存しない。
// コード進行の形は、一覧用の要約（heads）のローマ数字の列 roman（core/chord/roman.ts）で数える。楽譜は読まない（5,000件でも速い）。
// 演奏者・出典曲は、書き方の違い（全角半角・大文字小文字・前後の空白）を1つに数える（タグ・コレクションと同じ fold）。見せる名前は最初に見つけた書き方。
// 並びは件数の多い順、同じ件数は名前の順。「コードなし」「演奏者なし」「出典なし」はいつも最後。
import type { LibraryItem } from './phrases';
import { fold } from './search';

export type GroupBy = 'progression' | 'performer' | 'song';
export const GROUP_BYS: { key: GroupBy; label: string }[] = [
  { key: 'progression', label: 'コード進行' },
  { key: 'performer', label: '演奏者' },
  { key: 'song', label: '出典曲' },
];

export interface Group {
  /** グループの印（見せ方ごとに変わらない。開いていたグループに戻るため） */
  key: string;
  label: string;
  items: LibraryItem[];
  /** 空のグループ（コードなし・演奏者なし・出典なし）など、最後に置くもの */
  rest: boolean;
  /** コード進行：基準キーが未設定で、調号の長調から数えたものの件数 */
  fromSignature: number;
}

const NONE: Record<GroupBy, string> = { progression: 'コードなし', performer: '演奏者なし', song: '出典なし' };
/** 古い版のアプリが要約を書いて、ローマ数字の列がまだないもの（次に開いたときに作り直す） */
export const PENDING = '数え直し待ち';

function keyOf(it: LibraryItem, by: GroupBy): { key: string; label: string; rest: boolean } {
  if (by === 'progression') {
    const r = it.roman;
    if (!r) return it.meta.progression.trim() ? { key: 'r:?', label: PENDING, rest: true } : { key: 'r:', label: NONE[by], rest: true };
    return r.text ? { key: `r:${r.text}`, label: r.text, rest: false } : { key: 'r:', label: NONE[by], rest: true };
  }
  const v = (by === 'performer' ? it.meta.performer : it.meta.song).trim();
  const p = by === 'performer' ? 'p:' : 's:';
  return v ? { key: p + fold(v), label: v, rest: false } : { key: p, label: NONE[by], rest: true };
}

export function groupItems(items: LibraryItem[], by: GroupBy): Group[] {
  const m = new Map<string, Group>();
  for (const it of items) {
    const k = keyOf(it, by);
    let g = m.get(k.key);
    if (!g) m.set(k.key, (g = { ...k, items: [], fromSignature: 0 }));
    g.items.push(it);
    if (by === 'progression' && it.roman?.from === 'signature' && it.roman.text) g.fromSignature++;
  }
  return [...m.values()].sort(
    (a, b) => Number(a.rest) - Number(b.rest) || (a.rest && b.rest ? Number(a.label === NONE[by]) - Number(b.label === NONE[by]) : 0) || b.items.length - a.items.length || a.label.localeCompare(b.label, 'ja'),
  );
}

// ---- 見せ方（一覧に戻ったとき前の見せ方に戻す：判断点⑥）。このタブの中だけ ----

export interface GroupPlace {
  by: GroupBy;
  /** 開いていたグループの key。なければ null */
  open: string | null;
}

const PLACE_KEY = 'jpl.library.groups.v1';
const isBy = (v: unknown): v is GroupBy => v === 'progression' || v === 'performer' || v === 'song';

export function loadGroupPlace(storage: Storage | undefined = globalThis.sessionStorage): GroupPlace {
  try {
    const v = JSON.parse(storage?.getItem(PLACE_KEY) ?? 'null') as Partial<GroupPlace> | null;
    if (v && isBy(v.by)) return { by: v.by, open: typeof v.open === 'string' ? v.open : null };
  } catch {
    /* 無いことにする */
  }
  return { by: 'progression', open: null };
}

export function saveGroupPlace(p: GroupPlace, storage: Storage | undefined = globalThis.sessionStorage) {
  try {
    storage?.setItem(PLACE_KEY, JSON.stringify(p));
  } catch {
    /* 覚えられなくても困らない */
  }
}
