import { useEffect, useMemo } from 'react';
import { TonePlayer } from './audio/player';
import { buildInfo } from './build-info';
import { go, parseRoute, useRoute, type Route } from './library/route';
import { perfOn } from './perf';
import { EditTab } from './screens/EditTab';
import { PerfMeter } from './screens/PerfMeter';
import { Library } from './screens/Library';
import { Conflict } from './screens/conflict/Conflict';
import { Login } from './screens/settings/Login';
import { SelfTest } from './screens/settings/SelfTest';
import { Settings } from './screens/settings/Settings';
import { Trash } from './screens/settings/Trash';
import { createEditorStore } from './state/editor';
import { createLocalStore } from './storage/local';

/** D1：開くと一覧（#/）。フレーズを開くと編集タブ（#/phrase/<id>）。Phase 2の画面は library/route.ts に全部登録してある */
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

  // 画面が変わったら、フレーズを開く・閉じる（閉じるときは保存してから）。
  // 前のフレーズを保存できずに閉じられなかったら、そのフレーズの画面に戻す（黙って捨てない：不具合7）
  const id = route.name === 'phrase' ? route.id : null;
  useEffect(() => {
    const stayIfUnsaved = (ok: boolean, wanted: (r: Route) => boolean) => {
      const kept = store.getState().phrase;
      if (!ok && kept && kept.id !== id && wanted(parseRoute(window.location.hash))) go({ name: 'phrase', id: kept.id });
    };
    if (id) void store.getState().open(id).then((ok) => stayIfUnsaved(ok, (r) => r.name === 'phrase' && r.id === id));
    else void store.getState().close().then((ok) => stayIfUnsaved(ok, (r) => r.name !== 'phrase'));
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
          phrases={phrases}
          player={player}
          onBack={async () => {
            await store.getState().close();
            // 保存できなかったときは編集画面に残る（理由は画面に出ている）
            if (!store.getState().phrase) go({ name: 'library' });
          }}
        />
      ) : route.name === 'conflict' ? (
        <Conflict id={route.id} />
      ) : route.name === 'login' ? (
        <Login />
      ) : route.name === 'trash' ? (
        <Trash />
      ) : route.name === 'settings' ? (
        <Settings />
      ) : route.name === 'selftest' ? (
        <SelfTest />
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
