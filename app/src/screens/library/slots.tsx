// 一覧の差し込み口（Phase 5設計§5・§8.2）。枠はQ0、中身はC1（切り替え・コレクション）・C2（まとめて見る）・M1（行の習熟度の表示）。
// Library.tsx・PhraseList.tsx はQ0の後は差し込み口の周りを書き換えない。各作業は自分の部品のファイルだけを書く。
// 中身が入るまでは何も出さない（本番に押しても何も起きない枠を見せない：Q0の判断B）。
import type { LibraryItem } from '../../library/phrases';
import type { PhraseStore } from '../../storage/types';

/** 一覧の見せ方：すべて・コレクション（C1）・まとめて見る（C2） */
export type LibraryView = 'all' | 'collections' | 'groups';

export interface LibraryViewProps {
  /** 一覧の全部（ゴミ箱を除く） */
  items: LibraryItem[];
  store: PhraseStore;
  onOpen(id: string): void;
}

/** 一覧の上の切り替え「すべて｜コレクション｜まとめて見る」。C1 */
export function LibraryViewSwitch(_: { view: LibraryView; onChange(v: LibraryView): void }) {
  return null;
}

/** コレクションの画面（一覧の代わりに出す）。C1 */
export function CollectionsView(_: LibraryViewProps) {
  return null;
}

/** まとめて見る（コード進行の形・演奏者・出典曲）。C2 */
export function GroupsView(_: LibraryViewProps) {
  return null;
}

/** 一覧の各行の右側の小さな表示（「習得済み 5/12」など）。M1 */
export function RowBadges(_: { item: LibraryItem }) {
  return null;
}
