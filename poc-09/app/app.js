// POC-09 ログイン確認ページ（ビルドなしの素のJavaScript）
// supabase-js 2.119.2（vendor/supabase.js）で Google ログインし、
// RLS（行単位のアクセス制限）が本人以外を拒否するかを試す。
(function () {
  'use strict';

  const VERSION = 'v0.1';
  const LOG_KEY = 'poc09.log';
  const OWNER_KEY = 'poc09.owner';         // 本人テストで覚えた本人のIDと見張り行
  const LOGIN_T0_KEY = 'poc09.loginStart'; // ログインボタンを押した時刻
  const SENTINELS = ['sentinel-1', 'sentinel-2', 'sentinel-3'];
  const MANUAL = [
    ['R1', '本人のGoogleアカウントでログインでき、名前・伏せたメール・「許可済み」が出た'],
    ['R2', '再読み込み、タブを閉じて開き直しても、ログインが続いていた'],
    ['R4', 'Googleの画面でキャンセルすると、赤い文字で分かる説明が出て、ページは普通に使えた'],
    ['R5', 'ログアウトすると「未ログイン」になり、再読み込みしても未ログインのままだった'],
    ['R7a', '別アカウントでログインすると「未許可」と出た'],
    ['R9', 'Googleのテストユーザーから外した別アカウントは、Googleの画面で止められた'],
  ];

  const $ = (id) => document.getElementById(id);
  let current = { user: null, allowed: null };
  $('version').textContent = VERSION;

  // ---- 保存（この端末のブラウザー内） ------------------------------------
  const store = {
    get(key, fallback) {
      try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
    },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* 保存できなくても続ける */ } },
    remove(key) { try { localStorage.removeItem(key); } catch (e) { /* 無視 */ } },
  };

  // ---- 表示用：個人情報を伏せる --------------------------------------------
  function maskEmail(email) {
    if (!email) return '—';
    const [name, domain] = email.split('@');
    const d = (domain || '').split('.');
    return `${name.slice(0, 1)}***@${(d[0] || '').slice(0, 1)}***.${d.slice(1).join('.')}`;
  }
  const shortId = (id) => (id ? id.slice(0, 8) + '…' : '—');

  // ---- 設定の確認 ----------------------------------------------------------
  const cfg = window.POC09_CONFIG || {};
  const configured = /^https:\/\/.+/.test(cfg.url || '') && /^sb_publishable_/.test(cfg.publishableKey || '');
  if (!configured) $('config-warning').hidden = false;
  if (/^sb_secret_/.test(cfg.publishableKey || '')) {
    $('config-warning').textContent = 'config.js に secret key（sb_secret_…）が入っています。すぐに消して、Supabaseで鍵を作り直してください。';
    $('config-warning').hidden = false;
  }

  // ---- ログインから戻ったときのエラー（キャンセルなど）を先に読む ----------
  function readAuthErrorFromUrl() {
    const params = new URLSearchParams(location.search);
    const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
    const error = params.get('error') || hash.get('error');
    if (!error) return null;
    return {
      error,
      code: params.get('error_code') || hash.get('error_code') || '',
      description: params.get('error_description') || hash.get('error_description') || '',
    };
  }
  function friendlyAuthError(err) {
    const text = `${err.error || ''} ${err.code || ''} ${err.description || err.message || ''}`.toLowerCase();
    if (text.includes('access_denied') || text.includes('cancel')) {
      return 'ログインがキャンセルされました。もう一度「Googleでログイン」を押してください。';
    }
    if (text.includes('signup') || text.includes('sign up') || text.includes('not allowed')) {
      return 'このGoogleアカウントは登録が許可されていません。本人のアカウントでログインしてください。';
    }
    if (text.includes('network') || text.includes('fetch')) {
      return '通信できませんでした。電波やWi-Fiを確かめて、もう一度試してください。';
    }
    return 'ログインできませんでした。もう一度試してください。';
  }
  function showAuthError(err) {
    const el = $('auth-error');
    const detail = err.description || err.message || err.error || '';
    el.textContent = friendlyAuthError(err) + (detail ? `（詳細：${detail}）` : '');
    el.hidden = false;
  }
  const urlError = readAuthErrorFromUrl();

  if (!configured) {
    disableAll();
    renderManual();
    renderLog();
    return;
  }

  // ---- Supabaseの準備 --------------------------------------------------------
  const sb = window.supabase.createClient(cfg.url, cfg.publishableKey, {
    auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });

  async function refreshStatus() {
    const { data, error } = await sb.auth.getSession();
    if (error) showAuthError(error);
    const user = data && data.session ? data.session.user : null;
    current.user = user;
    current.allowed = null;
    if (user) {
      const r = await sb.from('poc09_allowed_users').select('user_id');
      current.allowed = !r.error && r.data.length === 1;
    }
    renderStatus();
  }

  function renderStatus() {
    const u = current.user;
    $('st-state').innerHTML = u ? '<span class="ok">ログイン中</span>' : '未ログイン';
    $('st-name').textContent = u ? (u.user_metadata && (u.user_metadata.full_name || u.user_metadata.name)) || '—' : '—';
    $('st-email').textContent = u ? maskEmail(u.email) : '—';
    $('st-uid').textContent = u ? shortId(u.id) : '—';
    $('st-allowed').innerHTML = !u ? '—' : current.allowed
      ? '<span class="ok">許可済み</span>' : '<span class="ng">未許可</span>';
    $('btn-login').disabled = !!u;
    $('btn-logout').disabled = !u;
    $('btn-owner').disabled = !u;
    $('btn-watch').disabled = !u;
    const t0 = store.get(LOGIN_T0_KEY, null);
    if (u && t0) {
      const ms = Date.now() - t0;
      store.remove(LOGIN_T0_KEY);
      $('st-login-ms').textContent = `${(ms / 1000).toFixed(1)} 秒（Googleの画面での操作を含む）`;
      addRecord({ id: 'login-time', label: 'ログインにかかった時間', pass: null, steps: [{ name: 'ms', got: ms }] });
    }
  }

  sb.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'TOKEN_REFRESHED') {
      setTimeout(refreshStatus, 0); // コールバック内で直接Supabaseを呼ばない（公式の注意）
    }
  });

  $('btn-login').addEventListener('click', async () => {
    $('auth-error').hidden = true;
    store.set(LOGIN_T0_KEY, Date.now());
    const { error } = await sb.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: location.origin + location.pathname },
    });
    if (error) { store.remove(LOGIN_T0_KEY); showAuthError(error); }
  });

  $('btn-logout').addEventListener('click', async () => {
    const { error } = await sb.auth.signOut();
    if (error) showAuthError(error);
    await refreshStatus();
  });

  // ---- テストの部品 ----------------------------------------------------------
  // expect: 'ok' 成功してほしい / 'deny' エラーか0件 / 'error' エラーであること
  function judge(expect, r, extra) {
    const count = r.error ? null : (Array.isArray(r.data) ? r.data.length : (r.data ? 1 : 0));
    let pass;
    if (expect === 'ok') pass = !r.error && (extra ? extra(r) : true);
    else if (expect === 'deny') pass = !!r.error || count === 0;
    else if (expect === 'error') pass = !!r.error;
    return {
      pass,
      got: r.error ? `エラー ${r.error.code || ''} ${r.error.message || ''}`.trim() : `成功 ${count}件`,
    };
  }

  async function runSteps(id, label, steps) {
    setBusy(true);
    const out = [];
    for (const s of steps) {
      let r;
      try { r = await s.run(); } catch (e) { r = { error: { code: 'EXCEPTION', message: String(e && e.message || e) } }; }
      const j = judge(s.expect, r, s.extra);
      out.push({ name: s.name, expect: s.expect, got: j.got, pass: j.pass });
      if (s.after && !r.error) s.after(r);
    }
    addRecord({ id, label, pass: out.every((x) => x.pass), steps: out });
    setBusy(false);
  }

  const items = () => sb.from('poc09_items');

  // R3 本人テスト
  $('btn-owner').addEventListener('click', async () => {
    let tempId = null;
    const steps = [
      { name: '見張り行を用意（無ければ3行追加）', expect: 'ok', run: async () => {
        const have = await items().select('title').in('title', SENTINELS);
        if (have.error) return have;
        const missing = SENTINELS.filter((t) => !have.data.some((x) => x.title === t));
        if (missing.length === 0) return { data: have.data };
        return items().insert(missing.map((title) => ({ title }))).select();
      } },
      { name: '取得', expect: 'ok', run: () => items().select('*'), extra: (r) => r.data.length >= 3 },
      { name: '追加', expect: 'ok', run: () => items().insert({ title: 'temp ' + new Date().toISOString() }).select(),
        extra: (r) => r.data.length === 1 && r.data[0].owner_id === current.user.id,
        after: (r) => { tempId = r.data[0].id; } },
      { name: '更新', expect: 'ok', run: () => items().update({ title: 'temp (updated)', updated_at: new Date().toISOString() }).eq('id', tempId).select(),
        extra: (r) => r.data.length === 1 },
      { name: '削除', expect: 'ok', run: () => items().delete().eq('id', tempId).select(), extra: (r) => r.data.length === 1 },
      { name: 'owner_idを別のIDに書き換える（拒否されるはず）', expect: 'deny',
        run: () => items().update({ owner_id: '00000000-0000-4000-8000-000000000000' }).eq('title', SENTINELS[0]).select() },
      { name: '見張り行を記録', expect: 'ok', run: async () => {
        const r = await items().select('id,title,updated_at').in('title', SENTINELS).order('title');
        if (!r.error) store.set(OWNER_KEY, { ownerId: current.user.id, rows: r.data, at: new Date().toISOString() });
        return r;
      }, extra: (r) => r.data.length === 3 },
    ];
    await runSteps('R3', '本人テスト', steps);
  });

  // R6・R7 拒否テスト（未ログイン・別アカウント）
  $('btn-deny').addEventListener('click', async () => {
    const owner = store.get(OWNER_KEY, null);
    const ownerId = owner ? owner.ownerId : null;
    const me = current.user ? current.user.id : null;
    if (me && ownerId && me === ownerId) {
      alertLike('いまは本人でログインしています。拒否テストは、ログアウトした状態か、別のアカウントで行ってください。');
      return;
    }
    const steps = [
      { name: 'データの取得', expect: 'deny', run: () => items().select('*') },
      { name: '追加（自分の行）', expect: 'error', run: () => items().insert({ title: 'intruder' }).select() },
      { name: '全件更新', expect: 'deny', run: () => items().update({ title: 'hacked' }).not('id', 'is', null).select() },
      { name: '全件削除', expect: 'deny', run: () => items().delete().not('id', 'is', null).select() },
      { name: '許可リストの取得', expect: 'deny', run: () => sb.from('poc09_allowed_users').select('*') },
      { name: '許可リストに自分を追加', expect: 'error',
        run: () => sb.from('poc09_allowed_users').insert({ user_id: me || '00000000-0000-4000-8000-000000000000' }).select() },
    ];
    if (ownerId) {
      steps.splice(2, 0, { name: '本人のIDを持ち主にして追加', expect: 'error',
        run: () => items().insert({ owner_id: ownerId, title: 'fake owner' }).select() });
      for (const row of owner.rows) {
        steps.push({ name: `本人の行 ${row.title} をidで更新`, expect: 'deny',
          run: () => items().update({ title: 'hacked' }).eq('id', row.id).select() });
        steps.push({ name: `本人の行 ${row.title} をidで削除`, expect: 'deny',
          run: () => items().delete().eq('id', row.id).select() });
      }
    }
    const id = me ? 'R7' : 'R6';
    await runSteps(id, me ? '拒否テスト（別アカウント）' : '拒否テスト（未ログイン）', steps);
  });

  // R8 見張り確認
  $('btn-watch').addEventListener('click', async () => {
    const owner = store.get(OWNER_KEY, null);
    if (!owner) { alertLike('先に本人で「R3 本人テスト」を実行してください（同じ端末・同じブラウザーで）。'); return; }
    const steps = [
      { name: '見張り行が本人テストのときと同じ', expect: 'ok',
        run: () => items().select('id,title,updated_at').in('title', SENTINELS).order('title'),
        extra: (r) => JSON.stringify(r.data) === JSON.stringify(owner.rows) },
      { name: '本人の行以外が混ざっていない（全件の持ち主が本人）', expect: 'ok',
        run: () => items().select('owner_id'), extra: (r) => r.data.every((x) => x.owner_id === current.user.id) },
    ];
    await runSteps('R8', '見張り確認', steps);
  });

  // R10 新規登録の試し（ログイン状態に影響しない別の接続で行う）
  $('btn-signup').addEventListener('click', async () => {
    const probe = window.supabase.createClient(cfg.url, cfg.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'poc09-probe' },
    });
    const rand = Math.random().toString(36).slice(2, 10);
    const steps = [
      { name: 'メールとパスワードでの新規登録', expect: 'error',
        run: () => probe.auth.signUp({ email: `poc09-${rand}@example.com`, password: `Pw-${rand}-${Date.now()}` }) },
      { name: '匿名ログイン', expect: 'error', run: () => probe.auth.signInAnonymously() },
    ];
    await runSteps('R10', '新規登録の試し', steps);
  });

  // ---- 起動 ------------------------------------------------------------------
  (async function start() {
    if (urlError) showAuthError(urlError);
    await refreshStatus();
    if (urlError || /[?&](code|error)=/.test(location.search) || location.hash) {
      history.replaceState(null, '', location.origin + location.pathname); // URLの一時情報を消す
    }
    renderManual();
    renderLog();
  })();

  // ===========================================================================
  function disableAll() {
    for (const id of ['btn-login', 'btn-logout', 'btn-owner', 'btn-deny', 'btn-watch', 'btn-signup']) $(id).disabled = true;
  }
  function setBusy(b) {
    for (const id of ['btn-owner', 'btn-deny', 'btn-watch', 'btn-signup']) $(id).disabled = b;
    if (!b) renderStatus();
  }
  function alertLike(msg) {
    addRecord({ id: 'note', label: msg, pass: null, steps: [] });
  }

  function addRecord(rec) {
    const log = store.get(LOG_KEY, []);
    log.push({
      ...rec,
      env: $('env').value || '（端末未選択）',
      user: current && current.user ? { email: maskEmail(current.user.email), id: shortId(current.user.id), allowed: current.allowed } : null,
      at: new Date().toISOString(),
    });
    store.set(LOG_KEY, log);
    renderLog();
  }

  function renderLog() {
    const log = store.get(LOG_KEY, []);
    const ol = $('log');
    ol.innerHTML = '';
    for (const r of log.slice().reverse()) {
      const li = document.createElement('li');
      const mark = r.pass === true ? '<span class="ok">合格</span>' : r.pass === false ? '<span class="ng">不合格</span>' : '';
      const who = r.user ? `${r.user.email}${r.user.allowed ? '（許可済み）' : '（未許可）'}` : '未ログイン';
      li.innerHTML = `<div><b>${esc(r.id)}</b> ${esc(r.label)} ${mark}</div>` +
        `<div class="detail">${esc(r.env)} ／ ${esc(who)} ／ ${esc(new Date(r.at).toLocaleString('ja-JP'))}</div>` +
        (r.steps.length ? `<div class="detail">${r.steps.map((s) =>
          `${s.pass === true ? '○' : s.pass === false ? '×' : '・'} ${esc(s.name)}：${esc(String(s.got))}`).join('\n')}</div>` : '');
      ol.appendChild(li);
    }
  }

  function renderManual() {
    const box = $('manual');
    box.innerHTML = '';
    for (const [id, q] of MANUAL) {
      const row = document.createElement('div');
      row.className = 'manual-row';
      row.innerHTML = `<div class="q"><b>${id}</b> ${esc(q)}</div><div class="a">` +
        `<button type="button" data-v="ok">できた</button><button type="button" class="secondary" data-v="ng">できなかった</button></div>`;
      row.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
        addRecord({ id, label: q, pass: b.dataset.v === 'ok', steps: [] });
      }));
      box.appendChild(row);
    }
  }

  $('btn-save').addEventListener('click', () => {
    const data = {
      poc: 'POC-09', page: VERSION, savedAt: new Date().toISOString(),
      userAgent: navigator.userAgent, screen: `${screen.width}x${screen.height}`,
      records: store.get(LOG_KEY, []),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    const env = ($('env').value || 'device').replace(/\s+/g, '-');
    a.download = `poc09-results-${env}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '')}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $('btn-clear').addEventListener('click', () => {
    if (window.confirm('この端末の記録を消します。よろしいですか？')) { store.remove(LOG_KEY); renderLog(); }
  });

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
})();
