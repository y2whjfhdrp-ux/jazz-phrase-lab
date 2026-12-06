// フレーズ画面の上のバーの差し込み口（Phase 2設計§6.4）。EditTab.tsx はF0の後は書き換えない。
// 各作業は自分の部品の中身だけを書く：同期の状態（F1）・情報（L2）・書き出し（X2）・競合の帯（G2）。
import type { EditorStore } from '../../state/editor';
import type { PhraseStore } from '../../storage/types';

export interface SlotProps {
  editor: EditorStore;
  phrases: PhraseStore;
}

/** 同期の状態（✓ 同期済み・↑ 送信待ち・⚠ 競合あり・🔒 読むだけ）。F1 */
export function SyncStatus(_: SlotProps) {
  return null;
}

/** 「情報」：メタデータの編集（iPadは下のシート、PCは右パネル）。L2 */
export function InfoButton(_: SlotProps) {
  return null;
}

/** 「書き出し」：MusicXML（.musicxml・.mxl）。X2 */
export function ExportButton(_: SlotProps) {
  return null;
}

/** 競合の帯（「⚠ 競合あり」→ 見比べの画面へ）。G2 */
export function ConflictBanner(_: SlotProps) {
  return null;
}
