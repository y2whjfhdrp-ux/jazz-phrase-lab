// ライブラリの検索欄・絞り込み・並べ替え（L2）の差し込み口。中身はL2がこのファイルだけに書く。
import type { LibraryItem } from '../../library/phrases';

export interface SearchBoxProps {
  /** 一覧の全部（ゴミ箱の中を除く）。候補を作るのに使う */
  items: LibraryItem[];
  /** 絞り込んだ結果を返す（L2）。F0は何もしない */
  onFilter(filtered: LibraryItem[] | null): void;
}

export function SearchBox(_: SearchBoxProps) {
  return null;
}
