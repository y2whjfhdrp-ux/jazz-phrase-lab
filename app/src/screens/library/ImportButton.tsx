// 「MusicXMLを読み込む」ボタン（X1）の差し込み口。中身はX1がこのファイルだけに書く。
import type { PhraseStore } from '../../storage/types';

export interface ImportButtonProps {
  store: PhraseStore;
  /** 読み込んで作ったフレーズを開く */
  onOpen(id: string): void;
  /** 断った理由・警告を一覧の上に出す */
  onMessage(text: string): void;
}

export function ImportButton(_: ImportButtonProps) {
  return null;
}
