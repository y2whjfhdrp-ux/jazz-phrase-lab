// 旋律を変えたときの確認（Phase 5 M1、設計§4.1、FR-LIB-06・AT-37）。
// 習熟度が付いたフレーズで、開いてから初めて音符（高さ・長さ・位置・タイ）を変えたときに、一度だけ聞く（state/editor.ts の masteryAsk）。
// 編集は止めない（帯で聞くだけ）。答えるまで帯は残る。「未習得に戻す」はUndoの対象ではない（メタデータと同じ：判断点4）。
import { useStore } from 'zustand';
import { masteryCounts } from '../../practice/mastery';
import type { SlotProps } from './slots';

export function MasteryPrompt({ editor }: SlotProps) {
  const ask = useStore(editor, (s) => s.masteryAsk);
  const mastery = useStore(editor, (s) => s.phrase?.meta.mastery);
  if (!ask) return null;
  const c = masteryCounts(mastery);
  return (
    <p className="message mastery-prompt" role="status" data-testid="mastery-prompt">
      音を直しました。このフレーズの習熟度（習得済み {c.mastered}/12{c.learning ? `・練習中 ${c.learning}` : ''}）はどうしますか。
      <button type="button" data-testid="mastery-keep" onClick={() => editor.getState().answerMastery(false)}>
        そのまま残す
      </button>
      <button type="button" data-testid="mastery-reset" onClick={() => editor.getState().answerMastery(true)}>
        未習得に戻す
      </button>
    </p>
  );
}
