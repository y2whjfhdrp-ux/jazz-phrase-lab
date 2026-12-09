// 再生ボタン（P2）。編集タブと練習タブで同じ部品を使う（Phase 3設計§2）。
// - 練習タブ：一時移調した楽譜（なければ正本）を、練習タブの設定すべてで鳴らす
// - 編集タブ：正本を、そのフレーズのBPM・Swing・メトロノームで鳴らす（カウントイン・ループは使わない）
// iPadの決まり（POC-14）：押した流れの中で、何も待たずに togglePlay を呼ぶ（設定の読み出しは localStorage なので待たない）。
import { useStore } from 'zustand';
import { playOptions } from '../../practice/play';
import { practiceSession } from '../../practice/session';
import { loadPractice } from '../../practice/settings';
import type { EditorStore } from '../../state/editor';
import { Icon } from '../../ui/Icon';

export function PlayButton({ editor, mode }: { editor: EditorStore; mode: 'edit' | 'practice' }) {
  const playing = useStore(editor, (s) => s.playing);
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
      const score = view ?? p.score;
      ed.togglePlay({ score, options: playOptions(score, settings, 'practice') });
    } else {
      ed.togglePlay({ options: playOptions(p.score, loadPractice(p.id), 'edit') });
    }
  };
  return (
    <button type="button" className="play" data-testid="play" aria-pressed={playing} onClick={press}>
      {/* V5：文字の代用（▶・■）をアイコンに */}
      <Icon name={playing ? 'stop' : 'play'} />
      {playing ? '停止' : '再生'}
    </button>
  );
}
