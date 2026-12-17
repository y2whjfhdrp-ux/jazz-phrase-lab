// 設定（#/settings）：テーマ・アカウント（ログイン中の名前・ログアウト）・アプリの版（L3、設計§5.3）。
// - テーマは端末ごとに覚える（同期しない）。最初は「端末に合わせる」（theme.ts）
// - ログアウトしても端末のフレーズは消さない。同じ人がまたログインすれば続きから使え、まだ送っていない分も送られる。
//   まだ送っていないフレーズがあるときだけ、件数を出して確かめる
// Phase 5 O1：音域は PitchRange.tsx。
// Phase 3：既定の練習設定（P2）・バックアップ・復元（K1）は、それぞれ PracticeDefaults.tsx・Backup.tsx に書く（H0で枠を置いた）。
import type { SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { signOut } from '../../auth/auth';
import { buildInfo, dbLabel } from '../../build-info';
import type { PhraseStore } from '../../storage/types';
import { Backup } from './Backup';
import { PitchRange } from './PitchRange';
import { PracticeDefaults } from './PracticeDefaults';
import { setThemeChoice, useThemeChoice, type ThemeChoice } from './theme';
import { Icon } from '../../ui/Icon';
import './settings.css';

const THEMES: { value: ThemeChoice; label: string }[] = [
  { value: 'system', label: '端末に合わせる' },
  { value: 'light', label: 'ライト' },
  { value: 'dark', label: 'ダーク' },
];

export function Settings({ sb, user, store }: { sb: SupabaseClient; user: string | null; store: PhraseStore }) {
  const theme = useThemeChoice();
  const [email, setEmail] = useState<string | null | undefined>(undefined);
  const [confirm, setConfirm] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  // B2：バックアップから設定を戻したら、既定の練習設定・音域の欄を読み直す（数字を変えて作り直す）
  const [restored, setRestored] = useState(0);

  useEffect(() => {
    void sb.auth.getSession().then(({ data }) => {
      const s = data.session;
      setEmail(s && s.user.id === user ? (s.user.email ?? s.user.id) : null);
    });
  }, [sb, user]);

  const logout = async (force = false) => {
    setBusy(true);
    if (!force) {
      const st = await store.status().catch(() => null);
      if (st?.kind === 'pending' && st.count > 0) {
        setConfirm(st.count);
        setBusy(false);
        return;
      }
    }
    await signOut(sb);
    location.replace(location.origin + location.pathname + '#/login');
    location.reload();
  };

  const builtAt = new Date(buildInfo.builtAt).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' });
  return (
    <main className="library settings" data-testid="screen-settings">
      <header className="topbar">
        <a className="back link-button" href="#/" data-testid="back">
          <Icon name="back" />
          一覧
        </a>
        <h1 className="title">設定</h1>
      </header>

      <section aria-labelledby="settings-theme">
        <h2 id="settings-theme">テーマ</h2>
        <div className="choices" role="radiogroup" aria-labelledby="settings-theme" data-testid="theme-choices">
          {THEMES.map((t) => (
            <button
              key={t.value}
              type="button"
              role="radio"
              aria-checked={theme === t.value}
              data-testid={`theme-${t.value}`}
              onClick={() => setThemeChoice(t.value)}
            >
              {theme === t.value && <Icon name="check" />}
              {t.label}
            </button>
          ))}
        </div>
        <p className="status">この端末だけに覚えます（ほかの端末には同期しません）。</p>
      </section>

      <section aria-labelledby="settings-account">
        <h2 id="settings-account">アカウント</h2>
        {email === undefined ? (
          <p className="status">確かめています…</p>
        ) : email ? (
          <p data-testid="account-state">ログイン中：{email}</p>
        ) : (
          <p data-testid="account-state">
            ログインしていません（ログインが切れています）。<a className="link-button" href="#/login">ログインする</a>
          </p>
        )}
        {confirm !== null ? (
          <div className="confirm" role="alert" data-testid="logout-confirm">
            <p>
              まだクラウドに送れていないフレーズが {confirm} 件あります。ログアウトしても端末からは消えず、同じアカウントでまたログインすると送られます。ログアウトしますか？
            </p>
            <p className="choices">
              <button type="button" className="danger" data-testid="logout-confirm-yes" disabled={busy} onClick={() => void logout(true)}>
                <Icon name="logout" />
                ログアウトする
              </button>
              <button type="button" data-testid="logout-confirm-no" disabled={busy} onClick={() => setConfirm(null)}>
                やめる
              </button>
            </p>
          </div>
        ) : (
          <p>
            <button type="button" data-testid="logout" disabled={busy || !user} onClick={() => void logout()}>
              <Icon name="logout" />
              {busy ? 'ログアウト中…' : 'ログアウト'}
            </button>
          </p>
        )}
        <p className="status">ログアウトしても、この端末のフレーズは消えません。</p>
      </section>

      <PracticeDefaults key={`defaults-${restored}`} />
      <PitchRange key={`range-${restored}`} />
      <Backup store={store} onSettingsRestored={() => setRestored((n) => n + 1)} />

      <section aria-labelledby="settings-version">
        <h2 id="settings-version">アプリの版</h2>
        <p data-testid="settings-version">
          版 {buildInfo.version}・{buildInfo.commit}・{builtAt}
          {dbLabel()}
        </p>
      </section>
    </main>
  );
}
