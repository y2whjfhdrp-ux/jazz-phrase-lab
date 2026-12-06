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

export async function signInWithGoogle(sb: SupabaseClient) {
  sessionStorage.removeItem(LOGIN_ERROR_KEY);
  const { error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: location.origin + location.pathname },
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
