// 再生ボタン（P2）。編集タブと練習タブで同じ部品を使う（Phase 3設計§2）。
// - 練習タブ：一時移調した楽譜（なければ正本）を、練習タブの設定すべてで鳴らす
// - 編集タブ：正本を、そのフレーズのBPM・Swing・メトロノームで鳴らす（カウントイン・ループは使わない）
// Phase 5 R2：練習タブで12キーがオンのときは、正本を12キーで鳴らす（一時移調のキー・半音は使わない。practice/twelve-play.ts）
// Phase 5 M2：練習タブで鳴らすときだけ、鳴らす直前に練習の記録の準備をする（practice/log.ts。編集タブは記録しない）
// iPadの決まり（POC-14）：押した流れの中で、何も待たずに togglePlay を呼ぶ（設定の読み出しは localStorage なので待たない）。
import { useStore } from 'zustand';
import { practiceLog } from '../../practice/log';
import { playOptions } from '../../practice/play';
import { practiceSession } from '../../practice/session';
import { loadPractice, loadRange, twelveOf } from '../../practice/settings';
import { baseKeyOf } from '../../practice/twelve';
import { startTwelve, stopTwelve } from '../../practice/twelve-play';
import type { EditorStore } from '../../state/editor';
import type { PhraseStore } from '../../storage/types';
import { Icon } from '../../ui/Icon';

export function PlayButton({ editor, mode, phrases }: { editor: EditorStore; mode: 'edit' | 'practice'; phrases?: PhraseStore }) {
  const playing = useStore(editor, (s) => s.playing);
  const twelve = useStore(practiceSession, (s) => mode === 'practice' && twelveOf(s.settings).enabled);
  const press = () => {
    const ed = editor.getState();
    const p = ed.phrase;
    if (!p) return;
    if (ed.playing) {
      ed.togglePlay();
      return;
    }
    if (mode === 'practice') {
      const { settings, view } = practiceSession.getState();
      const add = phrases?.addPracticeEvent?.bind(phrases);
      const arm = (kind: 'play' | 'twelve', key: number) =>
        practiceLog.arm(add ? { phraseId: p.id, kind, key, bpm: settings.bpm, write: add } : null);
      if (twelveOf(settings).enabled) {
        arm('twelve', baseKeyOf(p.score).pc);
        startTwelve((play) => ed.togglePlay(play), p.score, settings, loadRange());
        return;
      }
      stopTwelve(); // 前の12キー練習を忘れる（ふだんの再生のループの回数を12キーと取り違えないように）
      const score = view ?? p.score;
      arm('play', baseKeyOf(score).pc);
      ed.togglePlay({ score, options: playOptions(score, settings, 'practice') });
    } else {
      stopTwelve();
      practiceLog.arm(null);
      ed.togglePlay({ options: playOptions(p.score, loadPractice(p.id), 'edit') });
    }
  };
  return (
    <button type="button" className="play" data-testid="play" aria-pressed={playing} onClick={press}>
      {/* V5：文字の代用（▶・■）をアイコンに */}
      <Icon name={playing ? 'stop' : 'play'} />
      {playing ? '停止' : twelve ? '12キーで再生' : '再生'}
    </button>
  );
}
