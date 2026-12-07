// ログイン（Phase 2 F1。POC-09と同じ：Supabase AuthのGoogleログイン、許可リストの本人だけ）。
// - ログインの記録（セッション）は supabase-js がこの端末の localStorage に持つ（キーは AUTH_STORAGE_KEY）。
// - 「最後にログインした人」を端末に覚える（LAST_USER_KEY）。起動したら、ログインの確認を待たずにその人の端末のDBを開く
//   （休止中・ログイン切れでも端末の中身は見られて、編集できる：設計§3.4・§4.5）。
// - Googleから戻るときはURLの ?code=… で戻る（PKCEという安全な受け渡しの方式）。画面の切り替え（#）とぶつからない。
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE } from './config';

export const AUTH_STORAGE_KEY = 'jpl-auth';
export const LAST_USER_KEY = 'jpl.lastUser';
/** ログイン画面に出す、断られた理由（再読み込みをまたぐので sessionStorage に置く） */
export const LOGIN_ERROR_KEY = 'jpl.loginError';

export function createSupabase(): SupabaseClient {
  return createClient(SUPABASE.url, SUPABASE.publishableKey, {
    auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: AUTH_STORAGE_KEY },
  });
}

export const lastUser = (): string | null => {
  try {
    return localStorage.getItem(LAST_USER_KEY);
  } catch {
    return null;
  }
};

export function setLastUser(id: string) {
  localStorage.setItem(LAST_USER_KEY, id);
}

/** chooseAccount：Googleのアカウントを選び直す画面を出す（許可されていないアカウントで断られた後のやり直し。L3） */
export async function signInWithGoogle(sb: SupabaseClient, { chooseAccount = false } = {}) {
  sessionStorage.removeItem(LOGIN_ERROR_KEY);
  const { error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: location.origin + location.pathname, ...(chooseAccount ? { queryParams: { prompt: 'select_account' } } : {}) },
  });
  if (error) throw error;
}

/** 端末の名前（クラウドの「更新した端末」・競合の版に出す。だいたいで良い） */
export function deviceName(): string {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const touchMac = typeof navigator !== 'undefined' && /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  if (/iPad/.test(ua) || touchMac) return 'iPad';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/Android/.test(ua)) return 'Android';
  if (/Windows/.test(ua)) return 'PC（Windows）';
  if (/Macintosh/.test(ua)) return 'Mac';
  return 'PC';
}

/** ログイン前の確認の結果（L3）。ok 以外は理由を出して、Googleへは移らない */
export type CloudCheck = 'ok' | 'offline' | 'unreachable' | 'paused';

/** 休止中に返ってくるHTTPの番号（sync/remote.ts の PAUSED_STATUS と同じ） */
const PAUSED = new Set([540, 502, 503, 520, 521, 522, 523, 530]);

/**
 * Googleへ移る前に、クラウド（Supabaseのログインの窓口）が返事をするかを一度だけ確かめる。
 * 休止中・通信できないままGoogleへ移ると、戻ってきてから分かりにくい失敗になるため。
 * 確かめ方が分からない返事（休止の番号以外）は ok として進める（確認のせいでログインできなくならないように）
 */
export async function checkCloud(url: string, key: string, timeoutMs = 8000): Promise<CloudCheck> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'offline';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(`${url}/auth/v1/health`, { headers: { apikey: key }, signal: ctrl.signal, cache: 'no-store' });
    return PAUSED.has(r.status) ? 'paused' : 'ok';
  } catch {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'offline';
    // 返事の中身を読めなかっただけ（ブラウザーの読み取りの制限：CORS）かもしれないので、中身を読まない形でもう一度だけ確かめる。
    // これで届けば、クラウドは返事をしているので進める。休止中は返事の番号ではなく、つながらないことが多い（POC-10）
    try {
      await fetch(`${url}/auth/v1/health`, { mode: 'no-cors', signal: ctrl.signal, cache: 'no-store' });
      return 'ok';
    } catch {
      return 'unreachable';
    }
  } finally {
    clearTimeout(timer);
  }
}

/** ログイン前の確認で断ったときの言葉 */
export const CHECK_TEXT: Record<Exclude<CloudCheck, 'ok'>, string> = {
  offline: '通信できません（オフライン）。Wi-Fiやテザリングを確かめてから、もう一度試してください。',
  unreachable:
    'クラウドに届きません。通信が不安定か、クラウド（Supabase）が休止している可能性があります。少し待ってもう一度試し、続くときはSupabaseの管理画面でプロジェクトが休止していないか確かめてください。',
  paused: 'クラウド（Supabase）が休止中です。Supabaseの管理画面でプロジェクトを再開（Restore）してから、もう一度試してください。',
};

/**
 * ログアウト（L3）。この端末のログインの記録と「最後にログインした人」を消す。端末のDB（フレーズ）は消さない。
 * 同じ人がまたログインすれば、そのDBで続きから使え、まだ送っていない分も送られる。
 * scope: 'local' は通信できなくてもこの端末のログインを消す（クラウドへの取り消しは届けば行う）
 */
export async function signOut(sb: SupabaseClient) {
  try {
    await sb.auth.signOut({ scope: 'local' });
  } catch (e) {
    console.warn('ログアウトの通知を送れませんでした（この端末のログインは消します）', e);
  }
  try {
    localStorage.removeItem(AUTH_STORAGE_KEY);
    localStorage.removeItem(LAST_USER_KEY);
  } catch {
    // 消せない環境では何もしない
  }
}
