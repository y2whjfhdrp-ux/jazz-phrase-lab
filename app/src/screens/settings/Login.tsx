// ログイン画面（#/login）。F1の最小版に、断られた理由とやり直しを足した（L3、設計§5.3）。
// 一度もログインしていない端末・ログアウトした端末では、どの画面を開いてもここが出る（App.tsx）。
// 断られた理由は4つに分けて出す：
// - 許可されていないアカウント（Googleから戻った後に許可リストで断った：auth/boot.ts）→ アカウントを選び直してやり直す
// - 通信できない／クラウドに届かない／休止中（Googleへ移る前の確認：auth.ts の checkCloud）→ 直し方を書いて、もう一度試す
// - Googleの画面で中止した・Googleが断った（戻りのURLの ?error=…）
import type { SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { CHECK_TEXT, checkCloud, LOGIN_ERROR_KEY, signInWithGoogle } from '../../auth/auth';
import { SUPABASE } from '../../auth/config';
import { Icon } from '../../ui/Icon';
import './settings.css';

type Reason = 'not-allowed' | 'offline' | 'unreachable' | 'paused' | 'google' | 'start';

/** Googleから断られて戻ってきたときの理由（URLの ?error_description=…）。読んだらURLから消す */
function googleError(): string {
  const q = new URLSearchParams(location.search);
  const e = q.get('error_description') ?? q.get('error');
  if (!e) return '';
  history.replaceState(null, '', location.origin + location.pathname + location.hash);
  return e;
}

export function Login({ sb, user }: { sb: SupabaseClient; user: string | null }) {
  const [email, setEmail] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [problem, setProblem] = useState<{ reason: Reason; text: string } | null>(() => {
    const stored = sessionStorage.getItem(LOGIN_ERROR_KEY);
    if (stored) return { reason: 'not-allowed', text: stored };
    const g = googleError();
    if (g) return { reason: 'google', text: `Googleでのログインが完了しませんでした（${g}）。もう一度試してください。` };
    return null;
  });
  const [busy, setBusy] = useState<'' | 'checking' | 'moving'>('');

  useEffect(() => {
    void sb.auth.getSession().then(({ data }) => {
      const s = data.session;
      setEmail(s && s.user.id === user ? (s.user.email ?? s.user.id) : null);
      setChecked(true);
    });
  }, [sb, user]);

  const login = async () => {
    const chooseAccount = problem?.reason === 'not-allowed';
    setBusy('checking');
    setProblem(null);
    const check = await checkCloud(SUPABASE.url, SUPABASE.publishableKey);
    if (check !== 'ok') {
      setBusy('');
      setProblem({ reason: check, text: CHECK_TEXT[check] });
      return;
    }
    setBusy('moving');
    try {
      await signInWithGoogle(sb, { chooseAccount });
    } catch (e) {
      setBusy('');
      setProblem({ reason: 'start', text: `ログインを始められませんでした：${(e as Error).message}（通信を確かめて、もう一度試してください）` });
    }
  };

  const label =
    busy === 'checking'
      ? 'クラウドを確かめています…'
      : busy === 'moving'
        ? 'Googleに移動中…'
        : problem?.reason === 'not-allowed'
          ? '別のGoogleアカウントでログイン'
          : problem
            ? 'もう一度試す'
            : 'Googleでログイン';

  return (
    <main className="library login" data-testid="screen-login">
      <header className="topbar">
        {user && (
          <a className="back link-button" href="#/" data-testid="back">
            <Icon name="back" />
            一覧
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
              : 'ログインすると、PCとiPadでフレーズが同期されます。この端末で前に使っていたフレーズは、同じアカウントでログインすると続きから使えます（端末のフレーズは消えません）。'}
          </p>
          {problem && (
            <p className="status status-error login-problem" role="alert" data-testid="login-message" data-reason={problem.reason}>
              {problem.text}
            </p>
          )}
          <p>
            <button type="button" className="primary" data-testid="login-google" disabled={busy !== ''} onClick={() => void login()}>
              <Icon name="login" />
              {label}
            </button>
          </p>
        </>
      )}
    </main>
  );
}
