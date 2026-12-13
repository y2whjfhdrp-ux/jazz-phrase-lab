// 練習タブの「再生」（P2、Phase 3設計§3）：再生・停止、BPM、Even／Swing、メトロノーム、カウントイン、ループ（なし・全体・区間）。
// 設定は変えるたびに、このフレーズの設定として端末に覚える（practice/session.ts → settings.ts、同期しない）。
// 再生中に変えたとき（判断点5、2026-12-09 了解）：
//   BPM・Swing・メトロノームは次の小節の頭から、ループは次の繰り返しから（player.update）。カウントインは次の再生から。
//   一時移調（settings.transpose・view）が変わったら止める（鳴っている音の高さが途中で変わると分かりにくいため）。
import { useEffect } from 'react';
import { useStore } from 'zustand';
import type { LiveOptions } from '../../audio/types';
import { loopRange, measureLabels, rangeFromSelection, scoreBeatUnit } from '../../practice/play';
import { practiceSession, usePracticeSession } from '../../practice/session';
import type { LoopSetting } from '../../practice/settings';
import { BpmField, CountInField, MetronomeField, SwingField } from './fields';
import { PlayButton } from './PlayButton';
import type { PracticeSlotProps } from './slots';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function PlayControls({ editor, player, phrases }: PracticeSlotProps) {
  const settings = usePracticeSession((s) => s.settings);
  const view = usePracticeSession((s) => s.view);
  const phraseScore = useStore(editor, (s) => s.phrase?.score);
  const editSelection = useStore(editor, (s) => s.selection);
  const set = practiceSession.getState().setSettings;

  // 再生中の変更を、鳴っている再生に伝える
  useEffect(
    () =>
      practiceSession.subscribe((st, prev) => {
        const ed = editor.getState();
        if (!ed.playing || !ed.phrase) return;
        if (st.view !== prev.view || !same(st.settings.transpose, prev.settings.transpose)) {
          ed.togglePlay(); // 止める
          return;
        }
        const a = st.settings;
        const b = prev.settings;
        const change: Partial<LiveOptions> = {};
        if (a.bpm !== b.bpm) change.bpm = a.bpm;
        if (a.swing !== b.swing) change.swing = a.swing;
        if (a.metronome !== b.metronome) change.metronome = a.metronome;
        if (!same(a.loop, b.loop)) change.loop = loopRange(st.view ?? ed.phrase.score, a.loop);
        if (Object.keys(change).length) player.update(change);
      }),
    [editor, player],
  );

  if (!phraseScore) return null;
  const score = view ?? phraseScore;
  const labels = measureLabels(score);
  const last = labels.length - 1;
  const fromEdit = rangeFromSelection(phraseScore, editSelection);
  const loop = settings.loop;
  const range = loop.kind === 'range' ? { from: Math.min(loop.fromMeasure, last), to: Math.min(loop.toMeasure, last) } : null;
  const setLoop = (l: LoopSetting) => set({ loop: l });
  const pickKind = (kind: LoopSetting['kind']) => {
    if (kind !== 'range') return setLoop({ kind });
    // 区間にしたとき：編集タブで選んだ区間があればそれ、なければ前に選んだ区間、なければ全部の小節
    setLoop(fromEdit ?? (range ? { kind: 'range', fromMeasure: range.from, toMeasure: range.to } : { kind: 'range', fromMeasure: 0, toMeasure: last }));
  };

  return (
    <section className="practice-slot" aria-labelledby="practice-play" data-testid="practice-play">
      <h2 id="practice-play">再生</h2>
      <div className="practice-row">
        <PlayButton editor={editor} mode="practice" phrases={phrases} />
      </div>
      <BpmField bpm={settings.bpm} unit={scoreBeatUnit(score)} onChange={set} prefix="practice" />
      <SwingField swing={settings.swing} onChange={set} prefix="practice" />
      <MetronomeField metronome={settings.metronome} onChange={set} prefix="practice" />
      <CountInField countIn={settings.countIn} onChange={set} prefix="practice" />

      <div className="practice-field" role="radiogroup" aria-labelledby="practice-loop-label">
        <span id="practice-loop-label" className="practice-label">
          ループ
        </span>
        <div className="practice-row">
          {(
            [
              ['off', 'なし'],
              ['all', '全体'],
              ['range', '区間'],
            ] as const
          ).map(([kind, label]) => (
            <button key={kind} type="button" role="radio" aria-checked={loop.kind === kind} data-testid={`practice-loop-${kind}`} onClick={() => pickKind(kind)}>
              {label}
            </button>
          ))}
        </div>
        {range && (
          <div className="practice-row" data-testid="practice-loop-span">
            <label>
              <select
                data-testid="practice-loop-from"
                aria-label="区間の始まりの小節"
                value={range.from}
                onChange={(e) => {
                  const from = Number(e.target.value);
                  setLoop({ kind: 'range', fromMeasure: from, toMeasure: Math.max(from, range.to) });
                }}
              >
                {labels.map((l, i) => (
                  <option key={i} value={i}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <span>〜</span>
            <label>
              <select
                data-testid="practice-loop-to"
                aria-label="区間の終わりの小節"
                value={range.to}
                onChange={(e) => {
                  const to = Number(e.target.value);
                  setLoop({ kind: 'range', fromMeasure: Math.min(range.from, to), toMeasure: to });
                }}
              >
                {labels.map((l, i) => (
                  <option key={i} value={i}>
                    {l}
                  </option>
                ))}
              </select>
              小節
            </label>
            <button type="button" data-testid="practice-loop-from-edit" disabled={!fromEdit} onClick={() => fromEdit && setLoop(fromEdit)}>
              編集で選んだ区間
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
