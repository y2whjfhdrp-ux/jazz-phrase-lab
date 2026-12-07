// 練習タブの差し込み口（Phase 3設計§7.1・§8.3）。PracticeTab.tsx はH0の後は書き換えない。
// 各作業は自分の部品のファイルだけを書く：再生の操作（P2）・移調の操作（T2）。
import type { Player } from '../../audio/types';
import type { EditorStore } from '../../state/editor';
import type { PhraseStore } from '../../storage/types';

export interface PracticeSlotProps {
  editor: EditorStore;
  phrases: PhraseStore;
  player: Player;
}

/** 再生の操作（再生・停止、BPM、Swing、メトロノーム、カウントイン、ループ）。P2 */
export { PlayControls } from './PlayControls';

/** 移調の操作（基準キー、一時移調、オクターブ、綴りの手直し、上書き、別名保存）。T2 */
export { TransposeControls } from './TransposeControls';
