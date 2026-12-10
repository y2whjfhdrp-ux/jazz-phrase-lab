// 一覧の上の切り替え「すべて｜コレクション」（Phase 5 C1、設計§5.1）。
// 「まとめて見る」はC2が中身を作るときに VIEWS に1行足す（それまでは押しても何も起きない枠を見せない：C1の判断点①）。
// 見た目はフレーズ画面の「編集｜練習」と同じつながった切り替え（Design.md）。
import type { LibraryView } from './slots';
import './collections.css';

const VIEWS: { key: LibraryView; label: string }[] = [
  { key: 'all', label: 'すべて' },
  { key: 'collections', label: 'コレクション' },
];

export function ViewSwitch({ view, onChange }: { view: LibraryView; onChange(v: LibraryView): void }) {
  return (
    <div className="view-switch" role="group" aria-label="一覧の見せ方" data-testid="library-view">
      {VIEWS.map((v) => (
        <button key={v.key} type="button" data-testid={`view-${v.key}`} aria-pressed={view === v.key} onClick={() => onChange(v.key)}>
          {v.label}
        </button>
      ))}
    </div>
  );
}
