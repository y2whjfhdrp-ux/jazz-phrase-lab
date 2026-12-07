// Supabaseの接続先。本番（POC-09からのプロジェクト jazz-phrase-lab）と試し用（Phase 3 H0で作った2つ目 jpl-test）。
// どちらを使うかは組み立てのときに決まる（db-target.ts、設計§6.2）。PRの試し版・手元・自動テストは試し用。
// どちらも公開してよい値（publishable key は sb_publishable_ で始まる。データはRLSと許可リストで守る）。
// secret key（sb_secret_ で始まる）は絶対にここに書かない。
import type { DbTarget } from './db-target';

export const SUPABASE_TARGETS: Record<DbTarget, { url: string; publishableKey: string }> = {
  prod: {
    url: 'https://zzfbnzvrrbmnmujxytji.supabase.co',
    publishableKey: 'sb_publishable_WbQH_VZ-sETrnO2ePHPkNA_HnroG6tr',
  },
  // 守谷さんが試し用のプロジェクトを作ったら値を入れる（app/docs/H0_Setup.md のパートA）。
  // それまでは、どこにもつながらない名前（.invalid）にしておく：ログイン画面が「つながりません」と出すだけで、本番には触れない
  test: {
    url: 'https://jpl-test-not-set.invalid',
    publishableKey: 'sb_publishable_not_set',
  },
};

declare const __JPL_DB__: DbTarget | undefined;

/** この版がつながる先。Playwrightのテストの側（Node）から読むときは、組み立てと同じ「試し用」 */
export const DB_TARGET: DbTarget = typeof __JPL_DB__ === 'undefined' ? 'test' : __JPL_DB__;

export const SUPABASE = SUPABASE_TARGETS[DB_TARGET];
