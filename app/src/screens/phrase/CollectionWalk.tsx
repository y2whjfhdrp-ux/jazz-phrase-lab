// 「順に開く」（Phase 5 C1、設計§5.1）：コレクションから開いたとき、フレーズ画面の「編集｜練習」の横に
// 「コレクション名 3/8 ‹ ›」を出す。今のタブ（編集なら編集、練習なら練習）のまま前後のフレーズへ移る。
// 並びはコレクションの画面で開いたときに、このタブの中だけに覚える（library/collections.ts の saveWalk。同期しない）。
// 「×」で終える。一覧の「すべて」から開いたときも終わる（Library.tsx）。
import { useState } from 'react';
import { loadWalk, saveWalk, walkAt } from '../../library/collections';
import { hrefOf } from '../../library/route';
import { Icon } from '../../ui/Icon';

export function CollectionWalk({ id, current }: { id: string; current: 'edit' | 'practice' }) {
  const [walk, setWalk] = useState(loadWalk);
  const at = walkAt(walk, id);
  if (!walk || !at) return null;
  const href = (to: string) => hrefOf(current === 'practice' ? { name: 'practice', id: to } : { name: 'phrase', id: to });
  return (
    <nav className="collection-walk" aria-label={`コレクション「${walk.name}」を順に`} data-testid="collection-walk">
      {at.prev ? (
        <a className="walk-step" href={href(at.prev)} aria-label="前のフレーズ" title="前のフレーズ" data-testid="walk-prev">
          <Icon name="prev" />
        </a>
      ) : (
        <span className="walk-step" aria-hidden="true" data-testid="walk-prev-none">
          <Icon name="prev" />
        </span>
      )}
      <span className="walk-place" data-testid="walk-place">
        <span className="walk-name">{walk.name}</span> {at.index + 1}/{at.count}
      </span>
      {at.next ? (
        <a className="walk-step" href={href(at.next)} aria-label="次のフレーズ" title="次のフレーズ" data-testid="walk-next">
          <Icon name="next" />
        </a>
      ) : (
        <span className="walk-step" aria-hidden="true" data-testid="walk-next-none">
          <Icon name="next" />
        </span>
      )}
      <button
        type="button"
        className="walk-end"
        aria-label="順に開くのを終える"
        title="順に開くのを終える"
        data-testid="walk-end"
        onClick={() => {
          saveWalk(null);
          setWalk(null);
        }}
      >
        <Icon name="close" />
      </button>
    </nav>
  );
}
