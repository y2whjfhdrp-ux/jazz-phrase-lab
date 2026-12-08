// 設定：既定の練習設定（BPM・Swing・メトロノーム・カウントイン。Phase 3設計§3.3、P2）。
// まだ練習したことのないフレーズを開いたときに使う。端末ごとに覚え、同期しない（テーマと同じ扱い）。
// 一度練習したフレーズは、そのフレーズで最後に使った設定のまま（ここを変えても変わらない）。
import { useState } from 'react';
import { loadDefaults, saveDefaults, type PracticeSettings } from '../../practice/settings';
import { BpmField, CountInField, MetronomeField, SwingField } from '../practice/fields';

export function PracticeDefaults() {
  const [s, setS] = useState(() => loadDefaults());
  const change = (c: Partial<PracticeSettings>) => {
    saveDefaults({ ...s, ...c });
    setS(loadDefaults());
  };
  return (
    <section aria-labelledby="settings-practice" data-testid="settings-practice" className="practice-defaults">
      <h2 id="settings-practice">既定の練習設定</h2>
      <BpmField bpm={s.bpm} onChange={change} prefix="defaults" />
      <SwingField swing={s.swing} onChange={change} prefix="defaults" />
      <MetronomeField metronome={s.metronome} onChange={change} prefix="defaults" />
      <CountInField countIn={s.countIn} onChange={change} prefix="defaults" />
      <p className="status">まだ練習したことのないフレーズを開いたときに使います。この端末だけに覚えます（ほかの端末には同期しません）。</p>
    </section>
  );
}
