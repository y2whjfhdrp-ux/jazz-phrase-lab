// ログイン画面（#/login）。F1は最小版：「Googleでログイン」と、断られた理由。やり直しの案内の作り込みはL3。
// 一度もログインしていない端末では、どの画面を開いてもここが出る（App.tsx）。
import type { SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { LOGIN_ERROR_KEY, signInWithGoogle } from '../../auth/auth';

export function Login({ sb, user }: { sb: SupabaseClient; user: string | null }) {
  const [email, setEmail] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [message, setMessage] = useState(() => sessionStorage.getItem(LOGIN_ERROR_KEY) ?? '');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void sb.auth.getSession().then(({ data }) => {
      const s = data.session;
      setEmail(s && s.user.id === user ? (s.user.email ?? s.user.id) : null);
      setChecked(true);
    });
  }, [sb, user]);

  const login = async () => {
    setBusy(true);
    setMessage('');
    try {
      await signInWithGoogle(sb);
    } catch (e) {
      setBusy(false);
      setMessage(`ログインを始められませんでした：${(e as Error).message}（通信を確かめて、もう一度押してください）`);
    }
  };

  return (
    <main className="library login" data-testid="screen-login">
      <header className="topbar">
        {user && (
          <a className="back" href="#/" data-testid="back">
            ← 一覧
          </a>
        )}
        <h1 className="title">Jazz Phrase Lab</h1>
      </header>
      {checked && email ? (
        <p data-testid="login-state">
          ログイン中：{email}。<a href="#/">一覧へ</a>
        </p>
      ) : (
        <>
          <p data-testid="login-state">
            {user
              ? 'ログインが切れています。もう一度ログインすると、端末に保存済みのフレーズが送られます（端末のフレーズは消えません）。'
              : 'ログインすると、PCとiPadでフレーズが同期されます。前の版で作ったフレーズは、初めてログインしたときに自分のアカウントへ移ります。'}
          </p>
          <p>
            <button type="button" className="primary" data-testid="login-google" disabled={busy} onClick={() => void login()}>
              {busy ? 'Googleに移動中…' : 'Googleでログイン'}
            </button>
          </p>
        </>
      )}
      {message && (
        <p className="status status-error" role="alert" data-testid="login-message">
          {message}
        </p>
      )}
    </main>
  );
}
