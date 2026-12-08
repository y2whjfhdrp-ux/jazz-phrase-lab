// Playwrightの「偽のクラウド」：アプリがSupabaseへ送る通信を横取りし、手元のPostgreSQLに読み込んだ本番のSQL（app/supabase/schema.sql）の関数につなぐ。
// SupabaseのAPI（PostgREST）と同じく、ログインの記録（トークン）の sub を「だれか」にして関数を呼ぶ。
// ログインそのもの（Google）はまねず、ログイン済みの記録を localStorage に置いて始める。
import type { BrowserContext, Route } from '@playwright/test';
import type pg from 'pg';
import { SUPABASE } from '../../src/auth/config';
import { freshDb, rpc, U } from '../sql/db.mjs';

export { U };
const LAST_USER = 'jpl.lastUser';
const AUTH_KEY = 'jpl-auth';

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
/** 署名なしのトークン（偽のクラウドは中身の sub だけを見る） */
export const tokenFor = (sub: string) => {
  const exp = Math.floor(Date.now() / 1000) + 24 * 3600;
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, role: 'authenticated', aud: 'authenticated', exp, email: `${sub.slice(-2)}@example.test` })}.sig`;
};
const subOf = (auth: string | undefined): string => {
  const t = (auth ?? '').replace(/^Bearer /, '');
  try {
    const p = JSON.parse(Buffer.from(t.split('.')[1] ?? '', 'base64url').toString()) as { sub?: string };
    return p.sub ?? 'N';
  } catch {
    return 'N';
  }
};

export interface FakeCloud {
  db: pg.Client;
  /** 管理者としてSQLを実行する（アプリの通信と混ざらないよう、順番待ちして1つずつ） */
  query(sql: string, params?: unknown[]): Promise<pg.QueryResult>;
  /** 偽のクラウドに届いた関数の呼び出し（名前） */
  calls: string[];
  /** true の間は通信できない（オフライン） */
  offline: boolean;
  /** true の間は「休止から再開した直後」と同じ答え（関数がまだ読み込まれていない：404・PGRST202）。G1 */
  resuming: boolean;
  /** true の間は「休止中」と同じ答え（HTTP 540）。L3のログイン前の確認 */
  paused: boolean;
  attach(context: BrowserContext): Promise<void>;
  close(): Promise<void>;
}

/** 手元のPostgreSQLに新しいDBを作り、偽のクラウドを用意する */
export async function fakeCloud(name: string): Promise<FakeCloud> {
  const { db } = await freshDb('jpl_e2e_' + name.replace(/[^a-z0-9]/gi, '_').toLowerCase());
  // 1本の接続で順に（トランザクションが混ざらないように）
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(f: () => Promise<T>): Promise<T> => {
    const p = chain.then(f, f);
    chain = p.catch(() => {});
    return p;
  };
  const cloud: FakeCloud = {
    db,
    query: (sql, params = []) => serial(() => db.query(sql, params)),
    calls: [],
    offline: false,
    resuming: false,
    paused: false,
    async attach(context) {
      await context.route(`${SUPABASE.url}/**`, (route) => handle(route));
    },
    async close() {
      await db.end();
    },
  };
  const handle = async (route: Route) => {
    if (cloud.offline) return route.abort('internetdisconnected');
    const req = route.request();
    const url = new URL(req.url());
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    const rpcName = url.pathname.match(/^\/rest\/v1\/rpc\/([a-z0-9_]+)$/)?.[1];
    if (rpcName) {
      cloud.calls.push(rpcName);
      if (cloud.resuming) return json(404, { code: 'PGRST202', message: `Could not find the function public.${rpcName} in the schema cache`, details: null, hint: null });
      const args = req.postData() ? (JSON.parse(req.postData()!) as Record<string, unknown>) : {};
      const who = subOf(req.headers()['authorization']);
      const r = await serial(() => rpc(db, who, rpcName, args));
      if (r.ok) return json(200, r.data);
      const status = r.code === '42501' ? (who === 'N' ? 401 : 403) : r.code === 'PGRST202' ? 404 : r.code === 'P0002' ? 404 : 400;
      return json(status, { code: r.code, message: r.message, details: null, hint: null });
    }
    if (cloud.paused) return route.fulfill({ status: 540, contentType: 'text/plain', body: 'project paused', headers: { 'access-control-allow-origin': '*' } });
    if (url.pathname === '/auth/v1/health') return json(200, { version: 'fake', name: 'GoTrue', description: 'fake cloud' });
    if (url.pathname === '/auth/v1/logout') return route.fulfill({ status: 204 });
    if (url.pathname === '/auth/v1/user') {
      const sub = subOf(req.headers()['authorization']);
      return json(200, { id: sub, aud: 'authenticated', role: 'authenticated', email: `${sub.slice(-2)}@example.test` });
    }
    return json(404, { message: 'fake cloud: not handled ' + url.pathname });
  };
  return cloud;
}

/** ログインした状態でアプリを始める（Googleから戻った後と同じ：ログインの記録がある） */
export async function signIn(context: BrowserContext, user: string, { lastUser = true, again = false } = {}) {
  // again：ログアウトした後の入り直し。次にページを読み込む一番最初に、もう一度だけ記録を置く。
  // 開いているページに後から記録を置くと、アプリがそれを拾って許可の確認（jpl_whoami）を始め、
  // 直後の読み込み直しで打ち切られて「確かめられない」扱いになることがある（WebKitで時々起きた）
  const flag = again ? 'fake-signed-in-again' : 'fake-signed-in';
  const now = Math.floor(Date.now() / 1000);
  const session = {
    access_token: tokenFor(user),
    token_type: 'bearer',
    expires_in: 24 * 3600,
    expires_at: now + 24 * 3600,
    refresh_token: 'fake-refresh',
    user: { id: user, aud: 'authenticated', role: 'authenticated', email: `${user.slice(-2)}@example.test`, app_metadata: { provider: 'google' }, user_metadata: {}, created_at: new Date().toISOString() },
  };
  await context.addInitScript(
    ([key, value, lastKey, last, flag]) => {
      // 最初に開いたときだけ置く（後はアプリが書き換えた状態のまま：ログアウト・読み込み直しをまねられるように）
      if (sessionStorage.getItem(flag)) return;
      sessionStorage.setItem(flag, '1');
      localStorage.setItem(key, value);
      if (last) localStorage.setItem(lastKey, last);
      else localStorage.removeItem(lastKey);
    },
    [AUTH_KEY, JSON.stringify(session), LAST_USER, lastUser ? user : '', flag] as const,
  );
}
