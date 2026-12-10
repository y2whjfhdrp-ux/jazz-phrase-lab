// 一覧の各行の小さな表示（Phase 5 M1、設計§4.1）：習熟度が1つでも付いていれば「習得済み 5/12」。
// 形でも分かるように、全部習得済みは塗りの丸、それ以外は半分の丸を付ける（色だけに頼らない）。何もなければ出さない。
import type { LibraryItem } from '../../library/phrases';
import { masteryCounts } from '../../practice/mastery';
import { Icon } from '../../ui/Icon';
import './row-badges.css';

export function RowBadges({ item }: { item: LibraryItem }) {
  const c = masteryCounts(item.meta.mastery);
  if (c.mastered + c.learning === 0) return null;
  return (
    <span className="mastery-badge" data-testid="phrase-mastery" data-mastered={c.mastered} title={c.learning ? `練習中 ${c.learning}` : undefined}>
      <Icon name={c.mastered === 12 ? 'mastery-mastered' : 'mastery-learning'} size={14} />
      習得済み {c.mastered}/12
    </span>
  );
}
