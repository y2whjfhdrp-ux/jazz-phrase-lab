import { useEffect, useMemo } from 'react';
import { TonePlayer } from './audio/player';
import { buildInfo } from './build-info';
import { go, useRoute } from './library/route';
import { perfOn } from './perf';
import { EditTab } from './screens/EditTab';
import { PerfMeter } from './screens/PerfMeter';
import { Library } from './screens/Library';
import { createEditorStore } from './state/editor';
import { createLocalStore } from './storage/local';

/** D1：開くと一覧（#/）。フレーズを開くと編集タブ（#/phrase/<id>） */
export function App() {
  const { store, player, phrases } = useMemo(() => {
    const phrases = createLocalStore();
    const player = new TonePlayer({
      onStop: () => store.setState({ playing: false }),
      onLoading: (done, all) => store.setState({ message: done < all ? `音源を準備中… ${done}/${all}` : '' }),
    });
    const store = createEditorStore({ store: phrases, player });
    return { store, player, phrases };
  }, []);
  const route = useRoute();

  // 画面が変わったら、フレーズを開く・閉じる（閉じるときは保存してから）
  const id = route.name === 'phrase' ? route.id : null;
  useEffect(() => {
    if (id) void store.getState().open(id);
    else void store.getState().close();
  }, [id, store]);

  useEffect(() => {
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
      {id ? (
        <EditTab
          store={store}
          player={player}
          onBack={async () => {
            await store.getState().close();
            // 保存できなかったときは編集画面に残る（理由は画面に出ている）
            if (!store.getState().phrase) go({ name: 'library' });
          }}
        />
      ) : (
        <Library store={phrases} onOpen={(pid) => go({ name: 'phrase', id: pid })} />
      )}
      {perfOn && <PerfMeter />}
      <p className="build" data-testid="build-info">
        Jazz Phrase Lab 版 {buildInfo.version}・{buildInfo.commit}・{builtAt}
      </p>
    </div>
  );
}
