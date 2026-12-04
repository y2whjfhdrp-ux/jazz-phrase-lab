import { useEffect, useMemo } from 'react';
import { TonePlayer } from './audio/player';
import { buildInfo } from './build-info';
import { EditTab } from './screens/EditTab';
import { createEditorStore } from './state/editor';
import { createLocalStore } from './storage/local';

/** S2：開くと編集タブ。ライブラリ（一覧・新規作成）はD1 */
export function App() {
  const { store, player } = useMemo(() => {
    const player = new TonePlayer({
      onStop: () => store.setState({ playing: false }),
      onLoading: (done, all) => store.setState({ message: done < all ? `音源を準備中… ${done}/${all}` : '' }),
    });
    const store = createEditorStore({ store: createLocalStore(), player });
    return { store, player };
  }, []);

  useEffect(() => {
    void store.getState().load();
    // 閉じる・隠れるときは待たずに保存する（2秒待ちの途中でも消えないように）
    const flush = () => {
      if (document.visibilityState === 'hidden') void store.getState().save();
    };
    document.addEventListener('visibilitychange', flush);
    return () => document.removeEventListener('visibilitychange', flush);
  }, [store]);

  const builtAt = new Date(buildInfo.builtAt).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' });
  return (
    <div className="app" data-testid="app-root">
      <EditTab store={store} player={player} />
      <p className="build" data-testid="build-info">
        Jazz Phrase Lab 版 {buildInfo.version}・{buildInfo.commit}・{builtAt}
      </p>
    </div>
  );
}
