// POC-10 保存・同期の確認ページ（ビルドなしの素のJavaScript、ESモジュール）
// 端末のDB（Dexie.js 4.4.7）に先に保存し、Supabase（POC-09のプロジェクト）と同期する。
import Dexie from './vendor/dexie.mjs';
import { openLocal, createSync, countNotes } from './sync.js';
import { createRemote, makeFetch, createMeter, KIND_TEXT } from './remote.js';
import { FIXTURES } from './fixtures/phrases.js';
import { BUILD } from './build.js';

const PAGE_VERSION = 'v0.1';
const PUSH_DELAY_MS = 2000;   // 編集が止まってから送るまで（NFR-P08）
const PULL_EVERY_MS = 30000;  // 他の端末の変更を見に行く間隔
const LOG_KEY = 'poc10.log';
const USER_KEY = 'poc10.user';
const BLOCK_KEY = 'poc10.block';
const DEVICE_KEY = 'poc10.device';
const MANUAL = [
  ['M1', 'PCで作ったフレーズがiPadに出た（逆も）。タブに戻るとすぐ、そのままでも30秒以内'],
  ['M3', 'iPad：機内モードで編集→タブを閉じる→機内モードを切って開き直すと、編集が残っていて送られ、PCにも出た（重複なし）'],
  ['M4', 'PC：「通信を止める（疑似）」で編集→再読み込み→オフにすると、編集が残っていて送られた'],
  ['M5', '両方で同じフレーズを直すと、両方で「競合あり」。見比べて選んだ版が両方に反映された'],
  ['M6', '/v1/ で作った未送信の編集が、/v2/ を開いても残っていて送られた'],
  ['M7', '休止中は理由が出て編集が端末に残り、再開（Restore）後に自動で送られた。消えたものはない'],
];

const $ = (id) => document.getElementById(id);
const store = {
  get(key, fallback) { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* 続ける */ } },
  remove(key) { try { localStorage.removeItem(key); } catch (e) { /* 無視 */ } },
};
const fmtTime = (t) => (t ? new Date(t).toLocaleTimeString('ja-JP') : '—');
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uuid = () => crypto.randomUUID();
const deviceName = () => $('device').value || 'その他';

$('build').textContent = `${PAGE_VERSION}・${BUILD.name}（端末DBの形 ${BUILD.dbVersion}）`;
$('device').value = store.get(DEVICE_KEY, '');
$('device').addEventListener('change', () => store.set(DEVICE_KEY, $('device').value));
$('sw-block').checked = !!store.get(BLOCK_KEY, false);

// ---- 記録 -------------------------------------------------------------------
function addRecord(rec) {
  const log = store.get(LOG_KEY, []);
  log.push({ at: new Date().toISOString(), build: BUILD.name, device: deviceName(), ...rec });
  store.set(LOG_KEY, log.slice(-400));
  renderLog();
}
function renderLog() {
  const log = store.get(LOG_KEY, []);
  $('log').innerHTML = log.slice(-60).reverse().map((r) => {
    const mark = r.pass === true ? '<span class="ok">合格</span>' : r.pass === false ? '<span class="ng">不合格</span>' : '<span class="muted">記録</span>';
    return `<li>${mark} <b>${esc(r.id)}</b> ${esc(r.label || '')} <small>${esc(fmtTime(r.at))}・${esc(r.device)}・${esc(r.build)}</small>` +
      (r.detail ? `<pre>${esc(typeof r.detail === 'string' ? r.detail : JSON.stringify(r.detail, null, 1)).slice(0, 1500)}</pre>` : '') + '</li>';
  }).join('');
}
$('btn-save-log').addEventListener('click', () => {
  const data = { page: PAGE_VERSION, build: BUILD, device: deviceName(), userAgent: navigator.userAgent,
    screen: `${screen.width}x${screen.height}`, savedAt: new Date().toISOString(), log: store.get(LOG_KEY, []) };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `poc10-${(deviceName() || 'device').replace(/\s+/g, '-')}-${Date.now()}.json`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
});
$('btn-clear-log').addEventListener('click', () => { store.set(LOG_KEY, []); renderLog(); });

function renderManual() {
  $('manual').innerHTML = MANUAL.map(([id, text]) => `
    <div class="manual-item">
      <p><b>${id}</b> ${esc(text)}</p>
      <div class="buttons"><input id="memo-${id}" type="text" placeholder="メモ（任意）">
      <button type="button" data-m="${id}" data-r="1">合格</button>
      <button type="button" data-m="${id}" data-r="0" class="secondary">不合格</button></div>
    </div>`).join('');
  $('manual').querySelectorAll('button[data-m]').forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.m;
    addRecord({ id, label: MANUAL.find((m) => m[0] === id)[1], pass: b.dataset.r === '1', detail: $(`memo-${id}`).value || '' });
    $(`memo-${id}`).value = '';
  }));
}
renderManual();
renderLog();

// ---- Supabase ------------------------------------------------------------------
const cfg = window.POC10_CONFIG || {};
const configured = /^https:\/\/.+/.test(cfg.url || '') && /^sb_publishable_/.test(cfg.publishableKey || '');
if (!configured) $('config-warning').hidden = false;

const meter = createMeter();
let lastRaw = null;
const sb = configured ? window.supabase.createClient(cfg.url, cfg.publishableKey, {
  auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'poc10-auth' },
  global: { fetch: makeFetch({ isBlocked: () => $('sw-block').checked, meter, onRaw: (r) => { lastRaw = { at: new Date().toISOString(), ...r }; } }) },
}) : null;
const remote = sb ? createRemote(sb) : null;

let session = null;
let allowed = null;
let sync = null;
let localUserId = null;

// ---- 端末のDBを開く（ログインの確認より先。休止中・オフラインでも開ける） -----
async function openFor(userId) {
  if (localUserId === userId && sync) return;
  if (sync) sync.db.close();
  localUserId = userId;
  const db = openLocal(Dexie, `jpl-poc10-${userId}`, { dbVersion: BUILD.dbVersion });
  try {
    await db.open();
  } catch (e) {
    addRecord({ id: 'db-open', label: '端末のDBを開けない', pass: false, detail: `${e.name}: ${e.message}` });
    $('sync-reason').textContent = e.name === 'VersionError'
      ? 'この端末のDBは新しい版（v2）で作り直されています。v1のページでは開けません。v2のページを使ってください。'
      : `端末のDBを開けません：${e.message}`;
    $('sync-reason').hidden = false;
    return;
  }
  sync = createSync({
    db, remote, device: deviceName,
    log: (e) => {
      if (e.t === 'push' && e.status === 'conflict') addRecord({ id: 'conflict', label: '競合を検出（両方の版を保存）', pass: null, detail: e });
      if (e.t === 'resolve') addRecord({ id: 'resolve', label: '競合を片付けた', pass: null, detail: e });
      if (e.t === 'retire') addRecord({ id: 'retire', label: '打っている途中の競合の版を、新しい版に置き換えた（古い版はクラウドに残す）', pass: null, detail: e });
    },
  });
  sync.onChange(() => { render(); refreshEditorFromDb(); });
  render();
}

async function refreshAuth() {
  if (!sb) return;
  const { data, error } = await sb.auth.getSession();
  if (error) showAuthError(error.message);
  session = data && data.session ? data.session : null;
  if (session) {
    const u = session.user;
    store.set(USER_KEY, { id: u.id, name: (u.user_metadata && (u.user_metadata.full_name || u.user_metadata.name)) || '' });
    await openFor(u.id);
    const r = await sb.from('poc09_allowed_users').select('user_id');
    allowed = r.error ? null : r.data.length === 1;
  } else {
    allowed = null;
  }
  renderAuth();
  requestSync(0);
}

function renderAuth() {
  const saved = store.get(USER_KEY, null);
  $('st-auth').innerHTML = session ? '<span class="ok">ログイン中</span>'
    : saved ? '<span class="ng">ログインを確認できない</span>（この端末の保存は続けます）' : '未ログイン';
  $('st-allowed').innerHTML = allowed === true ? '<span class="ok">許可済み</span>' : allowed === false ? '<span class="ng">未許可</span>' : '—';
  $('btn-login').disabled = !sb || !!session;
  $('btn-logout').disabled = !sb || !session;
}
function showAuthError(text) {
  $('auth-error').textContent = /access_denied|cancel/i.test(text)
    ? 'ログインがキャンセルされました。もう一度「Googleでログイン」を押してください。'
    : `ログインできませんでした（${text}）`;
  $('auth-error').hidden = false;
}
{
  const q = new URLSearchParams(location.search);
  const h = new URLSearchParams(location.hash.replace(/^#/, ''));
  const err = q.get('error') || h.get('error');
  if (err) {
    showAuthError(`${err} ${q.get('error_description') || h.get('error_description') || ''}`);
    history.replaceState(null, '', location.pathname);
  }
}
$('btn-login').addEventListener('click', async () => {
  $('auth-error').hidden = true;
  const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } });
  if (error) showAuthError(error.message);
});
$('btn-logout').addEventListener('click', async () => {
  await sb.auth.signOut();
  // 端末のDBは消さない（未送信の編集を守る）。次に同じ人がログインすれば続きから送る。
  session = null;
  renderAuth();
  render();
});
if (sb) {
  sb.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'TOKEN_REFRESHED') setTimeout(refreshAuth, 0);
  });
}

// ---- 同期の予定 -----------------------------------------------------------------
let pushTimer = null;
let retryTimer = null;
let backoff = 0;
let outage = null;   // { since, kind, raw }
function requestSync(delay) {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(runSync, delay);
}
async function runSync() {
  if (!sync || !remote) return;
  if (!session) { render(); return; }
  const before = await sync.summary();
  const r = await sync.syncNow();
  if (r.ok) {
    backoff = 0;
    clearTimeout(retryTimer);
    if (outage) {
      addRecord({ id: 'recovered', label: '通信が戻り、自動で送った', pass: true,
        detail: { outageSeconds: Math.round((Date.now() - outage.since) / 1000), kind: outage.kind, waitingBefore: before.waiting, raw: outage.raw } });
      outage = null;
    }
  } else {
    const kind = r.error.kind;
    if (!outage || outage.kind !== kind) {
      addRecord({ id: 'unreachable', label: `送れない：${kind}`, pass: null, detail: { kind, message: r.error.detail, status: r.error.status, code: r.error.code, raw: lastRaw, waiting: before.waiting } });
    }
    if (!outage) outage = { since: Date.now(), kind, raw: lastRaw };
    else { outage.kind = kind; outage.raw = lastRaw; }
    backoff = Math.min(backoff ? backoff * 2 : 2000, 60000);
    clearTimeout(retryTimer);
    retryTimer = setTimeout(runSync, backoff);
  }
  render();
}
setInterval(() => { if (document.visibilityState === 'visible') runSync(); }, PULL_EVERY_MS);
window.addEventListener('online', () => runSync());
window.addEventListener('offline', () => render());
window.addEventListener('focus', () => runSync());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') runSync(); });
$('btn-sync').addEventListener('click', () => runSync());
$('sw-block').addEventListener('change', () => {
  store.set(BLOCK_KEY, $('sw-block').checked);
  addRecord({ id: 'switch', label: $('sw-block').checked ? '通信を止めた（疑似）' : '通信を戻した（疑似）', pass: null });
  runSync();
});

// ---- 表示 ----------------------------------------------------------------------
let rendering = false;
let renderAgain = false;
async function render() {
  if (rendering) { renderAgain = true; return; }
  rendering = true;
  try {
    do {
      renderAgain = false;
      await renderOnce();
    } while (renderAgain);
  } finally { rendering = false; }
}
async function renderOnce() {
  if (!sync) {
    $('sync-badge').textContent = store.get(USER_KEY, null) ? '端末のDBを準備中' : 'ログインしてください';
    $('sync-badge').className = 'badge';
    return;
  }
  const s = await sync.summary();
  const badge = $('sync-badge');
  const reason = $('sync-reason');
  if (s.conflicts) { badge.textContent = `競合あり ${s.conflicts}件`; badge.className = 'badge warn'; }
  else if (s.waiting && (s.lastError || !session)) { badge.textContent = `端末に保存済み・送信待ち ${s.waiting}件`; badge.className = 'badge ng'; }
  else if (s.waiting || s.busy) { badge.textContent = s.waiting ? `送信中・待ち ${s.waiting}件` : '同期中…'; badge.className = 'badge'; }
  else if (s.lastError) { badge.textContent = 'クラウドに届かない'; badge.className = 'badge ng'; }
  else if (!s.lastOkAt) { badge.textContent = session ? 'クラウドを確認中…' : '端末に保存済み'; badge.className = 'badge'; }
  else { badge.textContent = '同期済み'; badge.className = 'badge ok'; }
  if (!session && store.get(USER_KEY, null)) { reason.textContent = KIND_TEXT.auth; reason.hidden = false; }
  else if (s.lastError) { reason.textContent = (KIND_TEXT[s.lastError.kind] || s.lastError.detail) + (s.lastError.status ? `（HTTP ${s.lastError.status}）` : ''); reason.hidden = false; }
  else reason.hidden = true;
  $('st-last').textContent = fmtTime(s.lastOkAt);

  const phrases = await sync.db.phrases.toArray();
  const open = await sync.db.conflicts.where('resolved').equals(0).toArray();
  const conflictIds = new Set(open.map((c) => c.phraseId));
  phrases.sort((a, b) => (a.deleted - b.deleted) || ((b.localUpdatedAt || 0) - (a.localUpdatedAt || 0)) || String(a.title).localeCompare(b.title));
  $('list').innerHTML = phrases.map((p) => {
    const chip = conflictIds.has(p.id) ? '<span class="chip warn">競合あり</span>'
      : (p.dirty || p.pending) ? '<span class="chip ng">送信待ち</span>' : '<span class="chip ok">同期済み</span>';
    return `<li class="${p.deleted ? 'deleted' : ''}"><button type="button" class="link" data-open="${p.id}">${esc(p.title || '（題名なし）')}</button>
      ${chip}${p.deleted ? '<span class="chip">削除済み</span>' : ''}
      <small>音符${countNotes(p.body)}・版${p.serverVersion || '—'}・${esc(p.updatedBy || '')}</small></li>`;
  }).join('') || '<li class="muted">まだありません</li>';
  $('list').querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => openEditor(b.dataset.open)));

  $('conflict-card').hidden = open.length === 0;
  const byId = new Map(phrases.map((p) => [p.id, p]));
  $('conflicts').innerHTML = open.map((c) => {
    const cur = byId.get(c.phraseId);
    const side = (label, x, extra) => `<div class="side"><h3>${label}</h3>
      <p><b>${esc(x ? x.title : '—')}</b>${x && x.deleted ? '（削除）' : ''}</p>
      <p>音符 ${x ? countNotes(x.body) : 0}</p><p class="memo">${esc(x && x.body ? x.body.memo || '' : '')}</p><small>${extra}</small></div>`;
    return `<div class="conflict">
      ${side('いまの版（クラウド）', cur, cur ? `版${cur.serverVersion}・${esc(cur.updatedBy || '')}` : '')}
      ${side('競合した版', c, `版${c.baseVersion}をもとに・${esc(c.device || '')}・${fmtTime(c.createdAt)}`)}
      <div class="buttons"><button type="button" data-resolve="${c.id}" data-keep="current">いまの版を残す</button>
      <button type="button" data-resolve="${c.id}" data-keep="conflict">競合した版を採用</button></div></div>`;
  }).join('');
  $('conflicts').querySelectorAll('[data-resolve]').forEach((b) => b.addEventListener('click', async () => {
    try {
      const r = await sync.resolve(b.dataset.resolve, b.dataset.keep);
      if (r && r.status === 'stale') alertInPage('その間に別の端末で変更がありました。もう一度見比べて選んでください。');
    } catch (e) {
      alertInPage(e.kind ? (KIND_TEXT[e.kind] || e.detail) : String(e.message || e));
    }
  }));
  renderEditorState();
}
function alertInPage(text) {
  $('sync-reason').textContent = text;
  $('sync-reason').hidden = false;
}

// ---- フレーズの作成・編集 --------------------------------------------------------------
let editingId = null;
let editorBase = null;   // 編集画面に読み込んだときのクラウドの版

$('btn-new').addEventListener('click', async () => {
  if (!sync) { alertInPage('先にログインしてください（端末のDBは本人ごとに分けています）。'); return; }
  const fx = $('fixture').value;
  const score = JSON.parse(JSON.stringify(FIXTURES[fx]));
  const rec = await sync.create({ title: `${fx} ${new Date().toLocaleTimeString('ja-JP')}（${deviceName()}）`, body: { score, memo: '' } });
  openEditor(rec.id);
  requestSync(PUSH_DELAY_MS);
});

async function openEditor(id) {
  const rec = await sync.db.phrases.get(id);
  if (!rec) return;
  editingId = id;
  editorBase = rec.serverVersion;
  $('editor').hidden = false;
  fillEditor(rec);
  $('editor').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function fillEditor(rec) {
  $('ed-title').value = rec.title || '';
  $('ed-memo').value = (rec.body && rec.body.memo) || '';
  $('ed-notes').textContent = countNotes(rec.body);
  $('ed-version').textContent = rec.serverVersion || '—';
  $('ed-delete').disabled = !!rec.deleted;
}
async function refreshEditorFromDb() {
  if (!editingId || !sync || savingEdits) return;
  const rec = await sync.db.phrases.get(editingId);
  if (!rec || savingEdits) return;
  if (!rec.dirty && !rec.pending) {
    const same = rec.title === $('ed-title').value && ((rec.body && rec.body.memo) || '') === $('ed-memo').value;
    if (!same) fillEditor(rec);
    editorBase = rec.serverVersion;
  }
  $('ed-version').textContent = rec.serverVersion || '—';
  $('ed-notes').textContent = countNotes(rec.body);
  $('ed-other').textContent = rec.cloudChangedVersion && rec.cloudChangedVersion > rec.serverVersion && (rec.dirty || rec.pending)
    ? `別の端末で版${rec.cloudChangedVersion}に変わっています（送ると競合になります）` : '';
}
async function renderEditorState() {
  if (!editingId || !sync) return;
  const rec = await sync.db.phrases.get(editingId);
  if (!rec) return;
  $('ed-state').textContent = rec.dirty || rec.pending ? `端末に保存済み（${fmtTime(rec.localUpdatedAt)}）・送信待ち` : '同期済み';
}

// 編集のたびに端末へ保存し、止まって2秒で送る。
// 画面の値は待つ前に読む。保存が終わるまでは、取り込みで画面を書き換えない
// （書き換えると、打った文字が消える）。
let savingEdits = 0;
async function saveLocal(mutate) {
  if (!editingId) return;
  const id = editingId;
  const title = $('ed-title').value;
  const memo = $('ed-memo').value;
  savingEdits++;
  try {
    await saveLocalInner(id, title, memo, mutate);
  } finally {
    savingEdits--;
  }
}
async function saveLocalInner(editingId, title, memo, mutate) {
  const rec = await sync.db.phrases.get(editingId);
  if (!rec) return;
  const body = JSON.parse(JSON.stringify(rec.body || {}));
  const change = { title, body };
  body.memo = memo;
  if (mutate) mutate(body);
  // 画面に出していた版と、端末の版が違う（その間に取り込みがあった）なら、
  // 画面の版をもとにしたことにして送る → クラウドで競合になり、両方残る。
  await sync.db.transaction('rw', sync.db.phrases, async () => {
    const r = await sync.db.phrases.get(editingId);
    if (r && !r.dirty && !r.pending && editorBase != null && r.serverVersion !== editorBase) {
      r.serverVersion = editorBase;
      await sync.db.phrases.put(r);
    }
  });
  await sync.edit(editingId, change);
  requestSync(PUSH_DELAY_MS);
}
$('ed-title').addEventListener('input', () => saveLocal());
$('ed-memo').addEventListener('input', () => saveLocal());
$('ed-add').addEventListener('click', () => saveLocal((body) => {
  const ev = (body.score && body.score.events) || [];
  const last = ev.length ? ev[ev.length - 1] : null;
  const at = last ? last.at + last.len : 0;
  ev.push({ id: 'p10-' + uuid().slice(0, 8), at, len: 960, rest: false, pitch: { step: 'C', alter: 0, octave: 5 } });
  if (body.score) body.score.events = ev;
}));
$('ed-remove').addEventListener('click', () => saveLocal((body) => {
  const ev = (body.score && body.score.events) || [];
  for (let i = ev.length - 1; i >= 0; i--) if (!ev[i].rest) { ev.splice(i, 1); break; }
}));
$('ed-save').addEventListener('click', async () => { await saveLocal(); requestSync(0); });
$('ed-delete').addEventListener('click', async () => {
  if (!editingId) return;
  await sync.edit(editingId, { deleted: true });
  requestSync(0);
});
$('ed-close').addEventListener('click', () => { editingId = null; $('editor').hidden = true; });

// ---- M2 クラウドの自己テスト（本物のSupabaseで短く） ------------------------------------
$('btn-selftest').addEventListener('click', async () => {
  if (!remote || !session) { alertInPage('ログインしてから押してください。'); return; }
  const id = uuid();
  const body = { score: FIXTURES.X05, memo: '自己テスト' };
  const steps = [];
  const step = async (name, fn, ok) => {
    try {
      const got = await fn();
      steps.push({ name, pass: !!ok(got), got });
      return got;
    } catch (e) {
      steps.push({ name, pass: false, got: { error: e.kind || e.name, detail: e.detail || e.message, status: e.status } });
      return null;
    }
  };
  const op1 = uuid();
  const op3 = uuid();
  const cursor0 = (await sync.db.meta.get('cursor') || { value: 0 }).value;
  const dev = deviceName();
  await step('新規（版0から）', () => remote.push({ p_op_id: op1, p_id: id, p_base_version: 0, p_title: '自己テスト', p_body: body, p_deleted: false, p_device: dev }), (r) => r.status === 'applied' && r.version === 1);
  await step('同じ送信番号で再送→前の答え', () => remote.push({ p_op_id: op1, p_id: id, p_base_version: 0, p_title: '自己テスト', p_body: body, p_deleted: false, p_device: dev }), (r) => r.status === 'applied' && r.version === 1 && r.replay);
  await step('更新（版1から）', () => remote.push({ p_op_id: uuid(), p_id: id, p_base_version: 1, p_title: '自己テスト2', p_body: body, p_deleted: false, p_device: dev }), (r) => r.status === 'applied' && r.version === 2);
  const c = await step('古い版（1）から→競合', () => remote.push({ p_op_id: op3, p_id: id, p_base_version: 1, p_title: '自己テスト（競合）', p_body: body, p_deleted: false, p_device: dev }), (r) => r.status === 'conflict' && r.version === 2);
  await step('競合を再送→同じ競合', () => remote.push({ p_op_id: op3, p_id: id, p_base_version: 1, p_title: '自己テスト（競合）', p_body: body, p_deleted: false, p_device: dev }), (r) => r.status === 'conflict' && r.replay && c && r.conflict_id === c.conflict_id);
  await step('取り込みに版2と競合が入る', () => remote.pull(cursor0, 500), (r) => r.phrases.some((p) => p.id === id && p.version === 2) && r.conflicts.some((x) => x.phrase_id === id));
  await step('正本は版2のまま', () => remote.fetchPhrase(id), (r) => r && r.version === 2 && r.title === '自己テスト2');
  if (c) await step('競合を片付ける（いまの版を残す）', () => remote.resolve({ p_op_id: uuid(), p_conflict_id: c.conflict_id, p_keep: 'current', p_base_version: 2, p_device: dev }), (r) => r.status === 'resolved');
  await step('後片付け（削除の印）', () => remote.push({ p_op_id: uuid(), p_id: id, p_base_version: 2, p_title: '自己テスト2', p_body: body, p_deleted: true, p_device: dev }), (r) => r.status === 'applied' && r.version === 3);
  addRecord({ id: 'M2', label: 'クラウドの自己テスト', pass: steps.every((s) => s.pass), detail: steps.map((s) => `${s.pass ? '○' : '×'} ${s.name}${s.pass ? '' : ' ' + JSON.stringify(s.got)}`).join('\n') });
  runSync();
});

// ---- M8 容量・通信量（POC-11の簡易測定） --------------------------------------------------
$('btn-measure').addEventListener('click', async () => {
  if (!remote || !session) { alertInPage('ログインしてから押してください。'); return; }
  const dev = deviceName();
  try {
    await sync.syncNow();
    const fixtureChars = Object.fromEntries(Object.entries(FIXTURES).map(([k, v]) => [k, JSON.stringify({ score: v, memo: '' }).length]));
    meter.reset();
    const id = uuid();
    await remote.push({ p_op_id: uuid(), p_id: id, p_base_version: 0, p_title: '測定用（X01）', p_body: { score: FIXTURES.X01, memo: '' }, p_deleted: false, p_device: dev });
    const pushX01 = { ...meter.byKind.poc10_push };
    meter.reset();
    const cursor = (await sync.db.meta.get('cursor') || { value: 0 }).value;
    const withOne = await remote.pull(cursor, 200);
    const pullOne = { ...meter.byKind.poc10_pull, items: withOne.phrases.length };
    meter.reset();
    await remote.pull(withOne.cursor, 200);
    const pullEmpty = { ...meter.byKind.poc10_pull };
    await remote.push({ p_op_id: uuid(), p_id: id, p_base_version: 1, p_title: '測定用（X01）', p_body: { score: FIXTURES.X01, memo: '' }, p_deleted: true, p_device: dev });
    const usage = await remote.usage();

    const avgChars = Object.values(fixtureChars).reduce((a, b) => a + b, 0) / Object.keys(fixtureChars).length;
    const rowBytes = usage.phrases ? usage.phrases_row_bytes / usage.phrases : avgChars;
    const HEADER = 800; // 1回のやりとりのHTTPの見出し（ヘッダー）の分の目安
    const dbFor5000 = 5000 * rowBytes * 1.1 * 1.3; // 競合の版1割、索引などの付属分3割
    const pullsPerMonth = 2 * (3 * 3600 / (PULL_EVERY_MS / 1000)) * 30;   // 2台×1日3時間×30日
    const savesPerMonth = 200 * 30;                                           // 1日200回の保存（目安）
    const egress = pullsPerMonth * (pullEmpty.received + HEADER)
      + savesPerMonth * (pushX01.received + HEADER)
      + savesPerMonth * (pullOne.received + HEADER);                         // もう1台がその変更を受け取る
    const detail = {
      fixtureChars, usage, pushX01, pullOne, pullEmpty,
      estimate: {
        rowBytes: Math.round(rowBytes),
        db5000MB: +(dbFor5000 / 1e6).toFixed(1), dbLimitMB: 500,
        egressMonthMB: +(egress / 1e6).toFixed(1), egressLimitMB: 5000,
        assumptions: '2台×1日3時間、30秒ごとの取り込み、1日200回の保存、ヘッダー800バイト/回、競合1割・付属3割',
      },
    };
    $('measure').innerHTML = `<p>1フレーズ：平均 ${Math.round(avgChars)} 文字、DBでは約 ${Math.round(rowBytes)} バイト／行。` +
      `<br>5,000件の見込み：約 ${detail.estimate.db5000MB} MB（無料枠 500 MB）` +
      `<br>通信量の見込み：約 ${detail.estimate.egressMonthMB} MB／月（無料枠 5 GB）` +
      `<br>保存1回：送信 ${pushX01.sent} B・返事 ${pushX01.received} B、取り込み（変更なし）：返事 ${pullEmpty.received} B</p>`;
    addRecord({ id: 'M8', label: '容量・通信量（簡易）', pass: dbFor5000 < 250e6 && egress < 2500e6, detail });
  } catch (e) {
    addRecord({ id: 'M8', label: '容量・通信量（簡易）', pass: false, detail: { error: e.kind || e.name, message: e.detail || e.message } });
  }
  runSync();
});

// ---- 起動 ---------------------------------------------------------------------------
(async () => {
  const saved = store.get(USER_KEY, null);
  if (saved && saved.id) await openFor(saved.id);   // 先に端末のDB（休止中でも見られる）
  renderAuth();
  if (sb) await refreshAuth();
  render();
})();
