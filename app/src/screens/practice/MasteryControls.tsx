// 習熟度の操作（Phase 5設計§4.1、FR-LIB-06）。差し込み口はQ0、中身はM1。
// - 12キーのボタンを4度圏の順（C F B♭ … G）に固定して並べる（判断点1）。タップで 未習得→練習中→習得済み→未習得
// - 見せ方は色と形（空の丸・半分・塗り）。色だけに頼らない（要件§4.3）
// - 12キー練習の最中は、いま鳴っているキーのボタンを目立たせる（R2が practice/session.ts に置く twelve.pc を読むだけ）
// - 変えるとメタデータとして自動保存・同期される（editor.setMeta。Undoの対象ではない）
import { useStore } from 'zustand';
import { baseKeyOf } from '../../practice/twelve';
import { LEVEL_LABEL, MASTERY_ORDER, cycleLevel, levelOf, masteryCounts, masteryLabels, withLevel } from '../../practice/mastery';
import { usePracticeSession, type PracticeSessionState } from '../../practice/session';
import { Icon } from '../../ui/Icon';
import type { PracticeSlotProps } from './slots';
import './mastery.css';

/** 12キー練習でいま鳴っているキー（R2の twelve。鳴っていなければ null） */
const nowKey = (s: PracticeSessionState) => (s as PracticeSessionState & { twelve?: { pc: number } | null }).twelve?.pc ?? null;

export function MasteryControls({ editor }: PracticeSlotProps) {
  const phrase = useStore(editor, (s) => s.phrase);
  const readOnly = useStore(editor, (s) => s.readOnly);
  const now = usePracticeSession(nowKey);
  if (!phrase) return null;

  const mastery = phrase.meta.mastery;
  const labels = masteryLabels(baseKeyOf(phrase.score).key.mode);
  const counts = masteryCounts(mastery);
  const tap = (pc: number) => {
    const p = editor.getState().phrase;
    if (!p) return;
    editor.getState().setMeta(withLevel(p.meta, pc, cycleLevel(levelOf(p.meta.mastery, pc))));
  };

  return (
    <section className="practice-slot mastery" aria-labelledby="practice-mastery" data-testid="practice-mastery">
      <h2 id="practice-mastery">習熟度</h2>
      <div className="mastery-keys" role="group" aria-label="12キーの習熟度">
        {MASTERY_ORDER.map((pc) => {
          const level = levelOf(mastery, pc);
          return (
            <button
              type="button"
              key={pc}
              className="mastery-key"
              data-testid="mastery-key"
              data-pc={pc}
              data-level={level}
              data-now={now === pc || undefined}
              aria-label={`${labels[pc]}：${LEVEL_LABEL[level]}${now === pc ? '（いま練習中のキー）' : ''}`}
              title={`${LEVEL_LABEL[level]}（タップで変える）`}
              disabled={readOnly}
              onClick={() => tap(pc)}
            >
              <Icon name={`mastery-${level}`} size={16} />
              <span className="mastery-name">{labels[pc]}</span>
            </button>
          );
        })}
      </div>
      <p className="mastery-summary" data-testid="mastery-summary">
        習得済み {counts.mastered}/12{counts.learning > 0 ? `・練習中 ${counts.learning}` : ''}
      </p>
    </section>
  );
}
