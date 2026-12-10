// フレーズ画面の上のバーの差し込み口（Phase 2設計§6.4）。EditTab.tsx はF0の後は書き換えない。
// 各作業は自分の部品の中身だけを書く：同期の状態（F1）・情報（L2）・書き出し（X2）・競合の帯（G2）。
import type { EditorStore } from '../../state/editor';
import type { PhraseStore } from '../../storage/types';
import { ConflictBanner as ConflictBannerOnly } from './ConflictBanner';
import { MasteryPrompt } from './MasteryPrompt';

export interface SlotProps {
  editor: EditorStore;
  phrases: PhraseStore;
}

/** 同期の状態（✓ 同期済み・↑ 送信待ち・⚠ 競合あり）。F1 */
export { SyncStatus } from './SyncStatus';

/** 「情報」：メタデータの編集（iPadは下のシート、PCは右パネル）。L2 */
export { InfoButton } from './InfoPanel';

/** 「書き出し」：MusicXML（.musicxml・.mxl）。X2 */
export { ExportButton } from './ExportButton';

/**
 * 競合の帯（「⚠ 競合あり」→ 見比べの画面へ）。G2
 * Phase 5 M1：旋律を変えたときの習熟度の確認（MasteryPrompt）も同じ「帯」の場所に出す（EditTab.tsx を書き換えないため、ここで並べる）
 */
export function ConflictBanner(props: SlotProps) {
  return (
    <>
      <ConflictBannerOnly {...props} />
      <MasteryPrompt {...props} />
    </>
  );
}
