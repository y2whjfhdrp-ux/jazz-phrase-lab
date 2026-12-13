import { useEffect, useMemo } from 'react';
import { TonePlayer } from './audio/player';
import { toneFromUrl } from './audio/tone-flag';
import { buildInfo, dbLabel } from './build-info';
import { go, parseRoute, useRoute, type Route } from './library/route';
import { perfOn, recordPlayStart } from './perf';
import { EditTab } from './screens/EditTab';
import { PerfMeter } from './screens/PerfMeter';
import { UpdateBanner } from './screens/UpdateBanner';
import { Library } from './screens/Library';
import { Conflict } from './screens/conflict/Conflict';
import { PracticeTab } from './screens/practice/PracticeTab';
import { PrintPage } from './screens/print/PrintPage';
import { Login } from './screens/settings/Login';
import { SelfTest } from './screens/settings/SelfTest';
import { Settings } from './screens/settings/Settings';
import { Trash } from './screens/settings/Trash';
import { boot, watchAuth } from './auth/boot';
import { deviceName } from './auth/auth';
import { bindPracticeLog, practiceLog, setLogDevice } from './practice/log';
import { twelveSegmentOf } from './practice/twelve-play';
import { createEditorStore } from './state/editor';
import { demoCount, openDemoStore } from './library/demo';
import type { PhraseStore } from './storage/types';

/** 一度もログインしていない端末で、編集の部品に渡す空の保存先（画面はログイン画面だけを出すので使われない） */
const noStore = (): PhraseStore => {
  const none = () => Promise.reject(new Error('ログインしていません'));
  return { heads: async () => [], get: async () => undefined, save: none, trash: none, restore: none, subscribe: () => () => {}, status: async () => ({ kind: 'pending', count: 0, reason: 'signed-out' }), conflicts: async () => [], resolve: none };
};

/** D1：開くと一覧（#/）。フレーズを開くと編集タブ（#/phrase/<id>）。Phase 2の画面は library/route.ts に全部登録してある */
export function App() {
  const { store, player, phrases, b, demo } = useMemo(() => {
    const b = boot();
    // L1：?demo=5000 なら、同期しない試験用のDBで開く（本人のDB・クラウドには入らない）
    const demo = demoCount(window.location.search + window.location.hash);
    const phrases = demo ? openDemoStore(demo) : (b.phrases ?? noStore());
    const player = new TonePlayer({
      onStop: () => store.setState({ playing: false }),
      onLoading: (done, all) => store.setState({ message: done < all ? `音源を準備中… ${done}/${all}` : '' }),
      onFirstSound: recordPlayStart,
      // E5：?tone=… で音色の直しを聴き比べる
      tone: toneFromUrl(window.location.search + window.location.hash),
    });
    const store = createEditorStore({ store: phrases, player });
    // M2：練習タブの再生を練習の記録に書く（Player の始まり・終わりを受ける。画面をまたいで1回だけつなぐ）
    setLogDevice(deviceName);
    bindPracticeLog(player, practiceLog, twelveSegmentOf);
    return { store, player, phrases, b, demo };
  }, []);
  const route = useRoute();
  // F1：ログインの変化を受け取り、同期を始める
  useEffect(() => {
    const stop = watchAuth(b);
    b.engine?.start();
    return () => {
      stop();
      b.engine?.stop();
    };
  }, [b]);
  // 一度もログインしていない端末は、どの画面を開いてもログイン画面から始める
  const signedOut = !b.user && !demo;

  // 画面が変わったら、フレーズを開く・閉じる（閉じるときは保存してから）。
  // 前のフレーズを保存できずに閉じられなかったら、そのフレーズの画面に戻す（黙って捨てない：不具合7）
  // 編集タブと練習タブ（Phase 3 H0）は同じフレーズを開いたまま切り替える（未保存の編集を失わない）
  const id = (route.name === 'phrase' || route.name === 'practice') && !signedOut ? route.id : null;
  useEffect(() => {
    const stayIfUnsaved = (ok: boolean, wanted: (r: Route) => boolean) => {
      const kept = store.getState().phrase;
      if (!ok && kept && kept.id !== id && wanted(parseRoute(window.location.hash))) go({ name: 'phrase', id: kept.id });
    };
    if (id) void store.getState().open(id).then((ok) => stayIfUnsaved(ok, (r) => r.name === 'phrase' && r.id === id));
    else void store.getState().close().then((ok) => stayIfUnsaved(ok, (r) => r.name !== 'phrase'));
  }, [id, store]);

  // 画面（タブ）を切り替えたら再生を止める（AT-22、Phase 3設計§2）
  useEffect(() => {
    player.stop();
  }, [route.name, player]);

  useEffect(() => {
    // 閉じる・隠れるときは待たずに保存する（2秒待ちの途中でも消えないように）
    const flush = () => {
      if (document.visibilityState === 'hidden') void store.getState().save();
    };
    document.addEventListener('visibilitychange', flush);
    return () => document.removeEventListener('visibilitychange', flush);
  }, [store]);

  const backToLibrary = async () => {
    await store.getState().close();
    // 保存できなかったときはフレーズの画面に残る（理由は画面に出ている）
    if (!store.getState().phrase) go({ name: 'library' });
  };

  const builtAt = new Date(buildInfo.builtAt).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' });
  return (
    <div className="app" data-testid="app-root">
      <UpdateBanner onReload={() => store.getState().save()} />
      {route.name === 'login' || signedOut ? (
        <Login sb={b.sb} user={b.user} />
      ) : id && route.name === 'practice' ? (
        <PracticeTab id={id} store={store} phrases={phrases} player={player} onBack={backToLibrary} />
      ) : id ? (
        <EditTab store={store} phrases={phrases} player={player} onBack={backToLibrary} />
      ) : route.name === 'conflict' ? (
        <Conflict id={route.id} phrases={phrases} />
      ) : route.name === 'trash' ? (
        <Trash store={phrases} />
      ) : route.name === 'settings' ? (
        <Settings sb={b.sb} user={b.user} store={phrases} />
      ) : route.name === 'print' ? (
        <PrintPage ids={route.ids} opts={route.opts} store={phrases} onBack={() => go({ name: 'library' })} />
      ) : route.name === 'selftest' ? (
        <SelfTest sb={b.sb} remote={b.remote} />
      ) : (
        <Library store={phrases} onOpen={(pid) => go({ name: 'phrase', id: pid })} />
      )}
      {demo && (
        <p className="demo-note" data-testid="demo-note">
          試験データ {demo}件で開いています（この端末だけの試験用のDB。同期しません）
        </p>
      )}
      {perfOn && <PerfMeter />}
      <p className="build" data-testid="build-info">
        Jazz Phrase Lab 版 {buildInfo.version}・{buildInfo.commit}・{builtAt}
        {dbLabel()}
      </p>
    </div>
  );
}
