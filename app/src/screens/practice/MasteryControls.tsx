// 習熟度の操作（Phase 5設計§4.1、FR-LIB-06）。差し込み口はQ0、中身はM1。
// - 12キーのボタンを4度圏の順（C F B♭ … G）に固定して並べる（判断点1）。タップで 未習得→練習中→習得済み→未習得
// - 見せ方は色と形（空の丸・半分・塗り）。色だけに頼らない（要件§4.3）
// - 12キー練習の最中は、いま鳴っているキーのボタンを目立たせる（R2が practice/session.ts に置く twelve.pc を読むだけ）
// - 変えるとメタデータとして自動保存・同期される（editor.setMeta。Undoの対象ではない）
// - Phase 5 M2：ボタンの下に「今のキー：最後に練習した日・回数」（練習の記録 practice/log.ts）。
//   今のキーは、12キー中は鳴っているキー、それ以外は練習タブで見ているキー（一時移調した楽譜か正本の基準キー）
import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import type { PracticeEvent } from '../../practice/events';
import { keySummary, lastPracticedText, practiceLog } from '../../practice/log';
import { baseKeyOf } from '../../practice/twelve';
import { LEVEL_LABEL, MASTERY_ORDER, cycleLevel, levelOf, masteryCounts, masteryLabels, withLevel } from '../../practice/mastery';
import { usePracticeSession, type PracticeSessionState } from '../../practice/session';
import { Icon } from '../../ui/Icon';
import type { PracticeSlotProps } from './slots';
import './mastery.css';

/** 12キー練習でいま鳴っているキー（R2の twelve。鳴っていなければ null） */
const nowKey = (s: PracticeSessionState) => s.twelve?.pc ?? null;

export function MasteryControls({ editor, phrases }: PracticeSlotProps) {
  const phrase = useStore(editor, (s) => s.phrase);
  const readOnly = useStore(editor, (s) => s.readOnly);
  const now = usePracticeSession(nowKey);
  const view = usePracticeSession((s) => s.view);
  const events = usePracticeEvents(phrases, phrase?.id ?? null);
  if (!phrase) return null;

  const mastery = phrase.meta.mastery;
  const labels = masteryLabels(baseKeyOf(phrase.score).key.mode);
  const counts = masteryCounts(mastery);
  const shownKey = now ?? baseKeyOf(view ?? phrase.score).pc;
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
      {events && (
        <p className="mastery-last" data-testid="mastery-last" data-pc={shownKey}>
          {lastPracticedText(labels[shownKey] ?? '', keySummary(events, shownKey))}
        </p>
      )}
    </section>
  );
}

/** このフレーズの練習の記録（書き終わるたびに読み直す）。記録を持たない保存先では null（1行を出さない） */
function usePracticeEvents(phrases: PracticeSlotProps['phrases'], id: string | null): PracticeEvent[] | null {
  const [events, setEvents] = useState<PracticeEvent[] | null>(null);
  useEffect(() => {
    const read = phrases.practiceEvents?.bind(phrases);
    if (!id || !read) {
      setEvents(null);
      return;
    }
    let live = true;
    const load = () =>
      void read(id).then(
        (rows) => live && setEvents(rows),
        (e: unknown) => console.warn('練習の記録を読めませんでした', e),
      );
    load();
    const off = practiceLog.onWritten(load);
    return () => {
      live = false;
      off();
    };
  }, [phrases, id]);
  return events;
}
