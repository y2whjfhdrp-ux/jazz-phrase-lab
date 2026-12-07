// 起動のときに「だれの端末のDBを開くか」を決め、同期の部品をつなぐ（Phase 2 F1、設計§3.4・§4.5）。
// - 最後にログインした人がいれば、ログインの確認を待たずにその人のDBを開いて一覧を出す（起動3秒以内：NFR-P01）。
// - 一度もログインしていない端末では、ログイン画面から始める（phrases は null）。
// - ログインしたら、許可リストにいるかを確かめてから、その人を「最後にログインした人」にして読み込み直す。
import type { SupabaseClient } from '@supabase/supabase-js';
import { createLocalStore, DEVICE_DB, LEGACY_DB, userDbName } from '../storage/local';
import type { PhraseStore } from '../storage/types';
import { createSyncEngine, type SyncEngine } from '../sync/engine';
import { supabaseRemote, type Remote } from '../sync/remote';
import { withSync } from '../sync/store';
import { checkForUpdate } from '../sync/app-version';
import { createSupabase, deviceName, lastUser, LOGIN_ERROR_KEY, setLastUser } from './auth';

export interface Boot {
  sb: SupabaseClient;
  remote: Remote;
  /** 端末を使っている人（最後にログインした人）。いなければ null */
  user: string | null;
  phrases: PhraseStore | null;
  engine: SyncEngine | null;
}

export function boot(): Boot {
  const sb = createSupabase();
  const remote = supabaseRemote(sb);
  const user = lastUser();
  if (!user) return { sb, remote, user, phrases: null, engine: null };
  // 本人のDB。初めて開いたときは、F0の端末のDB（Phase 1の分を含む）とPhase 1のDBから写す（元は消さない）
  const local = createLocalStore(userDbName(user), { legacy: [DEVICE_DB, LEGACY_DB] });
  const engine = createSyncEngine({
    local: local.internals,
    remote,
    device: deviceName(),
    // 自分より新しい版のデータが届いた：公開中の版を確かめて「新しい版があります」を出す（G1）
    onNewer: () => void checkForUpdate(),
    signedIn: async () => {
      await local.ready;
      const { data } = await sb.auth.getSession();
      // 別の人のログインの記録で、この人のDBを送らない
      return data.session?.user.id === user;
    },
  });
  return { sb, remote, user, phrases: withSync(local, engine), engine };
}

/**
 * ログインの変化を受け取る。別の人（または初めての人）がログインしたら、許可を確かめて読み込み直す。
 * 同じ人なら、すぐ同期する。返り値でやめる
 */
export function watchAuth(b: Boot): () => void {
  const { data } = b.sb.auth.onAuthStateChange((_event, session) => {
    const id = session?.user.id;
    if (!id) return;
    // この中で supabase の別の呼び出しを待つと止まることがあるので、外に出してから行う
    setTimeout(() => void handle(id), 0);
  });
  const handle = async (id: string) => {
    if (id === b.user) {
      void b.engine?.syncNow();
      return;
    }
    // 許可を確かめられたときだけ、その人を「最後にログインした人」にする（その人のDBを作り、前の版の端末のフレーズを写すのはその後）。
    // 確かめられない（通信できない）ときも進めない：ログインしてもらい直す（2026-12-07 監査の直し②）
    let refusal: string | null = null;
    let offline = false;
    try {
      const me = await b.remote.whoami();
      if (!me.allowed) refusal = 'このGoogleアカウントは許可されていません（許可リストにありません）。別のアカウントでログインしてください。';
    } catch (e) {
      console.warn('許可リストを確かめられませんでした', e);
      offline = true;
      refusal = 'このアカウントが使えるか確かめられませんでした（通信が切れたかもしれません）。通信を確かめて、もう一度ログインしてください。';
    }
    if (refusal) {
      sessionStorage.setItem(LOGIN_ERROR_KEY, refusal);
      // 通信できないときはクラウドへのログアウトの知らせも届かないので、この端末の記録だけ消す（global だと消えずに残る）
      await b.sb.auth.signOut(offline ? { scope: 'local' } : undefined);
      location.hash = '#/login';
      location.reload();
      return;
    }
    setLastUser(id);
    location.replace(location.origin + location.pathname + '#/');
    location.reload();
  };
  return () => data.subscription.unsubscribe();
}
