// まとめて見る（Phase 5 C2、設計§5.2）。一覧の「まとめて見る」で、一覧の代わりに出る。見るだけで保存しない。
// - 上の切り替え「コード進行｜演奏者｜出典曲」→ グループの一覧（名前・件数、多い順）→ 1つ開くと中のフレーズ（押すと開く）。
// - コード進行は基準キーから見たローマ数字の列（core/chord/roman.ts）。基準キーが未設定のものは調号の長調から数え、その件数を出す。
// - まとめ方と開いていたグループは、このタブの中で覚える（一覧に戻ると前の見せ方：判断点⑥）。
// 計算は library/groups.ts。見た目はコレクションの画面（collections.css）と同じ部品を使う。
import { useState } from 'react';
import { saveWalk } from '../../library/collections';
import { GROUP_BYS, groupItems, loadGroupPlace, saveGroupPlace, type GroupBy, type GroupPlace } from '../../library/groups';
import { Icon } from '../../ui/Icon';
import type { LibraryViewProps } from './slots';
import './collections.css';
import './groups.css';

export function GroupsView({ items, onOpen }: LibraryViewProps) {
  const [place, setPlaceState] = useState<GroupPlace>(() => loadGroupPlace());
  const setPlace = (p: GroupPlace) => {
    setPlaceState(p);
    saveGroupPlace(p);
  };
  const groups = groupItems(items, place.by);
  const current = place.open ? groups.find((g) => g.key === place.open) : undefined;
  // 「すべて」と同じく、ここから開いたら「順に開く」（コレクション）を終える
  const open = (id: string) => {
    saveWalk(null);
    onOpen(id);
  };

  if (!current) {
    return (
      <section className="collections groups" aria-label="まとめて見る" data-testid="groups">
        <div className="view-switch group-by" role="group" aria-label="まとめ方" data-testid="group-by">
          {GROUP_BYS.map((b) => (
            <button key={b.key} type="button" data-testid={`group-by-${b.key}`} aria-pressed={place.by === b.key} onClick={() => setPlace({ by: b.key as GroupBy, open: null })}>
              {b.label}
            </button>
          ))}
        </div>
        {place.by === 'progression' && (
          <p className="group-note" data-testid="group-note">
            基準キーから見たローマ数字でまとめています（キーが違っても同じ進行は同じ所）。基準キーがないフレーズは、最初の調号の長調から数えます。
          </p>
        )}
        {groups.length === 0 ? (
          <p className="empty" data-testid="groups-empty">
            まだフレーズがありません。
          </p>
        ) : (
          <ul className="collection-list">
            {groups.map((g) => (
              <li key={g.key}>
                <button type="button" className="collection-row" data-testid="group-row" onClick={() => setPlace({ ...place, open: g.key })}>
                  <span className={`collection-title group-title${g.rest ? ' rest' : ''}`} data-testid="group-title">
                    {g.label}
                  </span>
                  {g.fromSignature > 0 && (
                    <span className="group-badge" data-testid="group-signature">
                      調号から {g.fromSignature}件
                    </span>
                  )}
                  <span className="collection-count" data-testid="group-count">
                    {g.items.length}件
                  </span>
                  <Icon name="next" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }

  return (
    <section className="collections groups" aria-label={`まとめて見る ${current.label}`} data-testid="group">
      <div className="collection-head">
        <button type="button" data-testid="group-back" onClick={() => setPlace({ ...place, open: null })}>
          <Icon name="back" />
          {GROUP_BYS.find((b) => b.key === place.by)?.label}の一覧
        </button>
        <h2 className="collection-name group-title" data-testid="group-name">
          {current.label}
        </h2>
        <span className="collection-count">{current.items.length}件</span>
      </div>
      <ul className="collection-members">
        {current.items.map((it) => (
          <li key={it.id} data-testid="group-member">
            <button type="button" className="member-open" data-testid="group-open" disabled={!!it.problem} onClick={() => open(it.id)}>
              <span className="member-title">{it.title}</span>
              <span className="member-sub">{sub(it, place.by)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** 中の1行の小さな説明：まとめ方に使っていない項目と、調号から数えた印 */
function sub(it: LibraryViewProps['items'][number], by: GroupBy): string {
  if (it.problem) return '開けません';
  const parts: string[] = [];
  if (by !== 'performer' && it.meta.performer) parts.push(it.meta.performer);
  if (by !== 'song' && it.meta.song) parts.push(it.meta.song);
  if (by === 'progression' && it.roman?.from === 'signature' && it.roman.text) parts.push('調号から数えた');
  if (by !== 'progression' && it.meta.progression) parts.push(it.meta.progression);
  if (it.readOnly) parts.push('読むだけ');
  return parts.join('・');
}
