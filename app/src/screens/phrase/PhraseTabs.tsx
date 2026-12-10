// フレーズ画面の「編集｜練習」の切り替え（Phase 3設計§2）。上のバーに置く。
// 切り替えてもフレーズは開いたまま（編集の状態 state/editor.ts は両方のタブで同じ）なので、未保存の編集を失わない。
// Phase 5 C1：コレクションから「順に開く」ときは、横に前へ・次へ（CollectionWalk）を出す。
import { hrefOf } from '../../library/route';
import { CollectionWalk } from './CollectionWalk';
import './phrase-tabs.css';

export function PhraseTabs({ id, current }: { id: string; current: 'edit' | 'practice' }) {
  const tabs = [
    { key: 'edit', label: '編集', href: hrefOf({ name: 'phrase', id }) },
    { key: 'practice', label: '練習', href: hrefOf({ name: 'practice', id }) },
  ] as const;
  return (
    <>
      <nav className="phrase-tabs" aria-label="フレーズの画面" data-testid="phrase-tabs">
        {tabs.map((t) => (
          <a
            key={t.key}
            href={t.href}
            className="phrase-tab"
            data-testid={`tab-${t.key}`}
            aria-current={current === t.key ? 'page' : undefined}
          >
            {t.label}
          </a>
        ))}
      </nav>
      <CollectionWalk key={id} id={id} current={current} />
    </>
  );
}
