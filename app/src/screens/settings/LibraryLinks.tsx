// 一覧の上のバーに置く、ゴミ箱・設定への入口（L3）。ゴミ箱の件数は自分で数える（Library.tsx は1行で置くだけ）。
import { useCallback, useEffect, useState } from 'react';
import type { PhraseStore } from '../../storage/types';
import { Icon } from '../../ui/Icon';
import './settings.css';

export function LibraryLinks({ store }: { store: PhraseStore }) {
  const [trashed, setTrashed] = useState(0);
  const count = useCallback(async () => {
    try {
      setTrashed((await store.heads()).filter((h) => h.deleted).length);
    } catch {
      setTrashed(0);
    }
  }, [store]);
  useEffect(() => void count(), [count]);
  useEffect(() => store.subscribe(null, () => void count()), [store, count]);
  return (
    <nav className="library-links" aria-label="ゴミ箱と設定">
      <a className="link-button" href="#/trash" data-testid="library-trash">
        <Icon name="trash" />
        ゴミ箱{trashed > 0 ? `（${trashed}）` : ''}
      </a>
      <a className="link-button" href="#/settings" data-testid="library-settings">
        <Icon name="settings" />
        設定
      </a>
    </nav>
  );
}
