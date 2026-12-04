// POC-14 統合検証のページ（ビルドなしの素のJavaScript）。各POCの部品をそのまま使ってつなぐ。
import Dexie from './lib/dexie.mjs';
import { openLocal, createSync, countNotes } from './lib/sync.js';
import { createRemote, makeFetch, createMeter, KIND_TEXT } from './lib/remote.js';

const PAGE_VERSION = 'v0.1';
const PUSH_DELAY_MS = 2000;       // 編集が止まってから保存・送信まで（NFR-P08）
const PULL_EVERY_MS = 30000;
const TITLE_PREFIX = 'POC-14';
const LOG_KEY = 'poc14.log', DEVICE_KEY = 'poc14.device', USER_KEY = 'poc14.user';
const MANUAL = [
  ['M2', 'X01を読み込み→音を1つ指で直す（▲▼・上書き）→一時移調→再生→分析表示。見た目・音に違和感がない'],
  ['M3', 'PCで直したフレーズがiPadに出た（逆も）。同じ楽譜になっている'],
  ['M4', '分析付きPDFを保存して開くと、欠けがない（描けない譜面は理由が出る）'],
  ['M5', '書き出した.mxlをMuseScore 4.7.7で開くと、見た目が合う'],
  ['M6', '起動時間（自動検査の「起動」欄）が3秒以内。初回と2回目'],
];
const X = window.PocMusicXML, Tr = window.PocTranspose, TL = window.PocTimeline, An = window.PocAnalysis,
  E = window.PocEdit, S = window.PocScreen, P = window.PocPdf, CH = window.PocChain, MD = window.JPLModel;

const $ = (id) => document.getElementById(id);
const store = {
  get(k, f) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : f; } catch (e) { return f; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 続ける */ } },
};
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const deviceName = () => $('device').value || 'その他';
const params = new URLSearchParams(location.search);
$('build').textContent = PAGE_VERSION;
$('device').value = store.get(DEVICE_KEY, '');
$('device').addEventListener('change', () => store.set(DEVICE_KEY, $('device').value));

// ---- 記録 ----------------------------------------------------------------------
function addRecord(rec) {
  const log = store.get(LOG_KEY, []);
  log.push({ at: new Date().toISOString(), device: deviceName(), ...rec });
  store.set(LOG_KEY, log.slice(-300));
  renderLog();
}
function renderLog() {
  $('log').innerHTML = store.get(LOG_KEY, []).slice(-40).reverse().map((r) => {
    const mark = r.pass === true ? '<span class="ok">合格</span>' : r.pass === false ? '<span class="ng">不合格</span>' : '<span class="muted">記録</span>';
    return `<li>${mark} <b>${esc(r.id)}</b> ${esc(r.label || '')} <small>${esc(new Date(r.at).toLocaleTimeString('ja-JP'))}・${esc(r.device)}</small>${r.detail ? `<pre>${esc(typeof r.detail === 'string' ? r.detail : JSON.stringify(r.detail, null, 1)).slice(0, 1200)}</pre>` : ''}</li>`;
  }).join('');
}
function download(name, data, type) {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
$('b-save-log').addEventListener('click', () => download(`poc14-${deviceName().replace(/\s+/g, '-')}-${Date.now()}.json`,
  JSON.stringify({ page: PAGE_VERSION, device: deviceName(), userAgent: navigator.userAgent, screen: `${screen.width}x${screen.height}`, savedAt: new Date().toISOString(), log: store.get(LOG_KEY, []), auto: lastAuto }, null, 2), 'application/json'));
$('b-clear-log').addEventListener('click', () => { store.set(LOG_KEY, []); renderLog(); });
$('manual').innerHTML = MANUAL.map(([id, text]) => `<div class="manual-item"><p><b>${id}</b> ${esc(text)}</p>
  <div class="buttons"><input id="memo-${id}" type="text" placeholder="メモ（任意）"><button type="button" data-m="${id}" data-r="1">合格</button>
  <button type="button" data-m="${id}" data-r="0" class="secondary">不合格</button></div></div>`).join('');
$('manual').querySelectorAll('button[data-m]').forEach((b) => b.addEventListener('click', () => {
  const id = b.dataset.m;
  addRecord({ id, label: MANUAL.find((m) => m[0] === id)[1], pass: b.dataset.r === '1', detail: $(`memo-${id}`).value || '' });
  $(`memo-${id}`).value = '';
}));
renderLog();

// ---- 後から読む部品（最初の表示を軽くする） ----------------------------------------
const loaded = new Map();
function loadScript(src) {
  if (!loaded.has(src)) loaded.set(src, new Promise((ok, ng) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => ng(new Error(src + ' を読み込めません')); document.head.appendChild(s); }));
  return loaded.get(src);
}
async function loadPdfParts() {
  for (const s of ['lib/pdf-music.js', 'lib/font-tables.js', 'lib/pdf-variants.js', 'lib/pdf-render.js', 'lib/jspdf.umd.min.js', 'lib/svg2pdf.umd.min.js', 'lib/pdf-methods.js']) await loadScript(s);
}
async function loadAudioParts() { await loadScript('lib/Tone.js'); await loadScript('lib/audio.js'); }

// ---- 楽譜の状態 ------------------------------------------------------------------
const state = { entry: null, score: null, history: [], sel: null, semis: 0, byId: null, phraseId: null, firstDrawAt: null };
let manifest = [];
const perf = {};

function shownScore() {
  if (!state.semis) return state.score;
  return Tr.transpose(state.score, { semis: state.semis }).score;
}
function draw() {
  const t0 = performance.now();
  const shown = shownScore();
  state.byId = S.render(shown, $('score'), { width: Math.max(600, Math.min(980, $('score').clientWidth || 900)) });
  for (const [id, g] of state.byId) {
    if (!g) continue;
    g.style.cursor = 'pointer';
    g.addEventListener('pointerup', (ev) => { ev.preventDefault(); select(id); });
    if (id === state.sel) g.classList.add('sel');
  }
  const ms = performance.now() - t0;
  if (state.firstDrawAt == null) { state.firstDrawAt = performance.now(); perf.startup = state.firstDrawAt; perf.firstDraw = ms; renderPerf(); }
  renderAnalysis(shown);
  return ms;
}
function select(id) {
  state.sel = id;
  const ev = state.score.events.find((e) => e.id === id);
  $('sel').textContent = ev ? `選択：${ev.rest ? '休符' : E.token(ev.pitch)}（${ev.id}、${ev.at} Tick）` : '音符をタップして選ぶ';
  for (const [k, g] of state.byId || []) if (g) g.classList.toggle('sel', k === id);
}
function renderAnalysis(shown) {
  $('analysis').hidden = !$('sw-an').checked;
  if (!$('sw-an').checked) return;
  const a = state.semis ? An.analyzeView(state.score, shown) : An.analyze(state.score);
  const rows = a.notes.map((n) => `<tr><td>${esc(n.id)}${n.grace ? '（前打音）' : ''}</td><td>${esc(n.pitch ? E.token(n.pitch) : '')}</td><td>${esc(n.chordTension || n.chordSimple || '–')}</td><td>${esc(n.keyDegree || '–')}</td></tr>`).join('');
  $('analysis').innerHTML = `<table><tr><th>音</th><th>音名${state.semis ? '（移調後）' : ''}</th><th>コード基準</th><th>キー基準</th></tr>${rows}</table>
    <p class="muted">ディグリー：${a.chords.map((c) => esc(c.roman || '–')).join('　')}${state.semis ? '（一時移調中は正本の度数を表示）' : ''}</p>`;
}
function setMsg(id, text, bad) { const el = $(id); el.textContent = text || ''; el.hidden = !text; if (el.classList.contains('reason')) el.style.borderLeftColor = bad ? '' : 'var(--ok)'; }

async function openBytes(name, bytes, entry) {
  try {
    const rd = CH.read(name, bytes, entry || {});
    state.entry = entry || { id: name }; state.score = rd.score; state.history = []; state.sel = null; state.semis = 0; state.phraseId = null;
    $('tr').value = '0';
    $('load-msg').textContent = `${rd.score.events.length}音・${rd.score.measures.length}小節${rd.concert ? `、${rd.concert.message}` : ''}${rd.warnings.length ? `、警告${rd.warnings.length}件` : ''}`;
    $('st-phrase').textContent = `${state.entry.id}（まだ保存していない）`;
    draw();
  } catch (e) {
    $('load-msg').textContent = '';
    setMsg('edit-msg', `読み込めません：${e.message}${e.code ? `（${e.code}）` : ''}。開いていた楽譜はそのままです。`, true);
  }
}
async function openEntry(entry) {
  const r = await fetch('fixtures/' + entry.file);
  await openBytes(entry.file, new Uint8Array(await r.arrayBuffer()), entry);
}
$('fixture').addEventListener('change', () => { const e = manifest.find((m) => m.id === $('fixture').value); if (e) openEntry(e); });
$('file').addEventListener('change', async () => {
  const f = $('file').files[0]; if (!f) return;
  await openBytes(f.name, new Uint8Array(await f.arrayBuffer()), { id: f.name.replace(/\.[^.]+$/, '') });
  $('file').value = '';
});
for (let n = -6; n <= 6; n++) $('tr').insertAdjacentHTML('beforeend', `<option value="${n}"${n === 0 ? ' selected' : ''}>${n === 0 ? 'なし（正本）' : (n > 0 ? '+' : '') + n + '半音'}</option>`);
$('tr').addEventListener('change', () => {
  const t0 = performance.now(); state.semis = Number($('tr').value); draw(); perf.transpose = performance.now() - t0; renderPerf();
});
$('sw-an').addEventListener('change', () => renderAnalysis(shownScore()));

// ---- 編集 ----------------------------------------------------------------------
function doEdit(cmd) {
  if (state.semis) { setMsg('edit-msg', '一時移調中は編集できません（正本を直すときは「なし」に戻してください）', true); return; }
  const t0 = performance.now();
  try {
    const r = E.apply(state.score, cmd);
    state.history.push(state.score); state.score = r.score;
    if (r.id) state.sel = r.score.events.some((e) => e.id === r.id) ? r.id : state.sel;
    setMsg('edit-msg', '');
    draw();
    perf.edit = performance.now() - t0; renderPerf();
    scheduleSave();
  } catch (e) {
    if (!(e instanceof E.EditError)) throw e;
    setMsg('edit-msg', `この編集はできません：${e.message}。楽譜は元のままです。`, true);
  }
}
const selEv = () => state.score && state.score.events.find((e) => e.id === state.sel);
function semitone(ev, dir) { return E.fromToken(MD.semitone(E.token(ev.pitch).replace(/(##|bb)/, (m) => m[0]), dir)); }
$('b-up').addEventListener('click', () => { const ev = selEv(); if (ev && ev.pitch) doEdit({ op: 'setPitch', id: ev.id, pitch: semitone(ev, 1) }); });
$('b-down').addEventListener('click', () => { const ev = selEv(); if (ev && ev.pitch) doEdit({ op: 'setPitch', id: ev.id, pitch: semitone(ev, -1) }); });
const lastPitch = () => { const ev = selEv(); if (ev && ev.pitch) return ev.pitch; const p = state.score.events.filter((e) => e.pitch && e.at <= (ev ? ev.at : 0)).at(-1); return p ? p.pitch : { step: 'C', alter: 0, octave: 4 }; };
$('b-over').addEventListener('click', () => { const ev = selEv(); if (ev) doEdit({ op: 'overwrite', at: ev.at, len: Number($('len').value), pitch: lastPitch() }); });
$('b-ins').addEventListener('click', () => { const ev = selEv(); if (ev) doEdit({ op: 'insert', at: ev.at, len: Number($('len').value), pitch: lastPitch() }); });
$('b-del').addEventListener('click', () => { const ev = selEv(); if (ev) doEdit({ op: 'remove', id: ev.id }); });
$('b-undo').addEventListener('click', () => {
  if (!state.history.length) return;
  state.score = state.history.pop();
  if (!state.score.events.some((e) => e.id === state.sel)) state.sel = null;
  draw(); select(state.sel); scheduleSave();
});

// ---- 再生 ----------------------------------------------------------------------
let player = null;
// iPad Safari: sound may only start right inside the tap, before any waiting (POC-06 §3.8).
// So the audio context is made and woken here synchronously, and Tone.js is attached to it after it loads.
let audioCtx = null;
function unlockAudio() {
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* old Safari */ } // play even in silent mode
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state !== 'running') audioCtx.resume();
  const src = audioCtx.createBufferSource(); // a silent sound, started inside the tap
  src.buffer = audioCtx.createBuffer(1, 1, audioCtx.sampleRate); src.connect(audioCtx.destination); src.start(0);
}
$('b-play').addEventListener('click', async () => {
  if (!state.score) return;
  try {
    unlockAudio();
    if (!player) {
      $('out-msg').textContent = '音源を準備中…';
      const t0 = performance.now();
      await loadAudioParts();
      window.Tone.setContext(audioCtx);
      await window.Tone.start();
      const bank = await window.PocAudio.loadSamples('samples/', (d, n) => { $('out-msg').textContent = `音源を準備中… ${d}/${n}`; });
      bank.clicks = window.PocAudio.makeClicks(window.Tone.getContext().rawContext);
      player = new window.PocAudio.Player(bank);
      perf.audioLoad = performance.now() - t0;
    }
    await window.Tone.start();
    const t1 = performance.now();
    const tl = TL.build(shownScore(), { bpm: 120, swing: 0.5, countIn: 0, loop: null });
    const raw = window.Tone.getContext().rawContext;
    const startAt = player.start(tl, { sound: 'piano' });
    perf.playStart = performance.now() - t1 + (startAt - raw.currentTime) * 1000;
    $('out-msg').textContent = '再生中';
    player.onstop = () => { $('out-msg').textContent = ''; };
    renderPerf();
  } catch (e) { $('out-msg').textContent = '再生できません：' + e.message; }
});
$('b-stop').addEventListener('click', () => { if (player) player.stop(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && player && player.playing) player.stop(); });

// ---- PDF・.mxl ------------------------------------------------------------------
$('b-pdf').addEventListener('click', async () => {
  if (!state.score) return;
  $('out-msg').textContent = 'PDFを作成中…';
  const t0 = performance.now();
  try {
    await loadPdfParts();
    const conv = P.toFixture(state.score, An.analyze(state.score));
    if (conv.unsupported.length) { $('out-msg').textContent = `この譜面はPDFにできません（今のPDF部品が描けないもの：${conv.unsupported.join('、')}）`; return; }
    const built = window.PocRender.build(conv.fx, 'analysis-all');
    const pdf = await window.PocMethods.makePdfB(built);
    download(`${state.entry.id}_analysis_B.pdf`, new Blob([pdf.bytes], { type: 'application/pdf' }));
    perf.pdf = performance.now() - t0; renderPerf();
    $('out-msg').textContent = `PDF ${built.pages.length}ページ・${(pdf.bytes.length / 1024).toFixed(0)} KB`;
  } catch (e) { $('out-msg').textContent = 'PDFを作れません：' + e.message; }
});
$('b-mxl').addEventListener('click', () => {
  if (!state.score) return;
  const bytes = X.toMxl(X.writeXml(state.score), `${state.entry.id}.musicxml`);
  download(`${state.entry.id}_POC14.mxl`, new Blob([bytes], { type: 'application/vnd.recordare.musicxml' }));
});

// ---- 保存・同期（POC-09・10の部品） --------------------------------------------------
const cfg = window.POC14_CONFIG || {};
const sb = /^https:\/\//.test(cfg.url || '') && !params.has('offline') ? window.supabase.createClient(cfg.url, cfg.publishableKey, {
  auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'poc14-auth' },
  global: { fetch: makeFetch({ isBlocked: () => false, meter: createMeter(), onRaw: () => {} }) },
}) : null;
const remote = sb ? createRemote(sb) : null;
let session = null, sync = null, userId = null;

async function openFor(uid) {
  if (userId === uid && sync) return;
  if (sync) sync.db.close();
  userId = uid;
  const db = openLocal(Dexie, `jpl-poc14-${uid}`);
  await db.open();
  sync = createSync({ db, remote, device: deviceName });
  sync.onChange(() => renderSync());
  renderSync();
}
async function refreshAuth() {
  if (!sb) { $('st-auth').textContent = 'クラウドなし（確認用の動作）'; return; }
  const { data } = await sb.auth.getSession();
  session = data && data.session ? data.session : null;
  if (session) { store.set(USER_KEY, { id: session.user.id }); await openFor(session.user.id); }
  else { const saved = store.get(USER_KEY, null); if (saved) await openFor(saved.id); }
  $('st-auth').innerHTML = session ? '<span class="ok">ログイン中</span>' : '未ログイン';
  $('b-login').disabled = !!session; $('b-logout').disabled = !session;
  runSync();
}
$('b-login').addEventListener('click', () => sb && sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } }));
$('b-logout').addEventListener('click', async () => { await sb.auth.signOut(); session = null; refreshAuth(); });
if (sb) sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') setTimeout(refreshAuth, 0); });

let saveTimer = null, lastEditAt = 0;
function scheduleSave() {
  lastEditAt = performance.now();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, PUSH_DELAY_MS);
}
async function saveNow() {
  if (!sync || !state.score) { $('sync-badge').textContent = sync ? '' : 'ログインすると保存・同期します'; return; }
  perf.saveDelay = performance.now() - lastEditAt; renderPerf();
  const body = { score: state.score, memo: '' };
  if (state.phraseId) await sync.edit(state.phraseId, { body });
  else {
    const rec = await sync.create({ title: `${TITLE_PREFIX} ${state.entry.id} ${new Date().toLocaleTimeString('ja-JP')}（${deviceName()}）`, body });
    state.phraseId = rec.id;
  }
  runSync();
}
async function runSync() {
  if (!sync || !session) { renderSync(); return; }
  await sync.syncNow();
  renderSync();
}
setInterval(() => { if (document.visibilityState === 'visible') runSync(); }, PULL_EVERY_MS);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') runSync(); });
$('b-sync').addEventListener('click', () => runSync());
async function renderSync() {
  if (!sync) { $('sync-badge').textContent = sb ? 'ログインしてください' : '確認用（クラウドなし）'; return; }
  const s = await sync.summary();
  const badge = $('sync-badge');
  if (s.conflicts) { badge.textContent = `競合あり ${s.conflicts}件`; badge.className = 'badge warn'; }
  else if (s.waiting) { badge.textContent = `端末に保存済み・送信待ち ${s.waiting}件`; badge.className = 'badge ng'; }
  else if (s.lastError) { badge.textContent = 'クラウドに届かない'; badge.className = 'badge ng'; }
  else { badge.textContent = s.lastOkAt ? '同期済み' : '端末に保存済み'; badge.className = 'badge ok'; }
  setMsg('sync-reason', s.lastError ? (KIND_TEXT[s.lastError.kind] || s.lastError.detail) : '', true);
  const list = (await sync.db.phrases.toArray()).filter((p) => !p.deleted && String(p.title).startsWith(TITLE_PREFIX) && !/自動検査/.test(p.title))
    .sort((a, b) => (b.localUpdatedAt || 0) - (a.localUpdatedAt || 0)).slice(0, 15);
  $('list').innerHTML = list.map((p) => `<li><button type="button" class="link" data-open="${p.id}">${esc(p.title)}</button>
    <span class="chip ${p.dirty ? 'ng' : 'ok'}">${p.dirty ? '送信待ち' : '同期済み'}</span><small>音符${countNotes(p.body)}・版${p.serverVersion || '—'}・${esc(p.updatedBy || '')}</small></li>`).join('') || '<li class="muted">まだありません</li>';
  $('list').querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', async () => {
    const rec = await sync.db.phrases.get(b.dataset.open);
    state.entry = { id: rec.title.replace(/^POC-14 /, '').split(' ')[0] }; state.score = rec.body.score; state.history = []; state.sel = null; state.semis = 0; state.phraseId = rec.id;
    $('tr').value = '0'; $('st-phrase').textContent = rec.title; draw();
  }));
}

// ---- 自動検査（M1。Node.jsの自動テストも同じ関数を使う） --------------------------------
let lastAuto = null;
function renderPerf() {
  const res = performance.getEntriesByType('resource');
  const sum = (arr, k) => arr.reduce((a, r) => a + (r[k] || 0), 0);
  const early = res.filter((r) => r.startTime <= (perf.startup || Infinity));
  const nav = performance.getEntriesByType('navigation')[0];
  const rows = [
    ['S1 最初に読んだ量', `${(sum(early, 'decodedBodySize') / 1024).toFixed(0)} KB（通信 ${(sum(early, 'transferSize') / 1024).toFixed(0)} KB、${early.length}件）`],
    ['S1 今までに読んだ量（後から読む部品を含む）', `${(sum(res, 'decodedBodySize') / 1024).toFixed(0)} KB（通信 ${(sum(res, 'transferSize') / 1024).toFixed(0)} KB）`],
    ['S2 起動（開いてから楽譜が出るまで）', perf.startup ? `${(perf.startup / 1000).toFixed(2)} 秒${nav ? `（HTMLの受信まで ${(nav.responseEnd / 1000).toFixed(2)} 秒）` : ''}` : '—'],
    ['S3 1音の編集→描き直し', perf.edit ? `${perf.edit.toFixed(0)} ms` : '—'],
    ['S4 描画（最初の楽譜）', perf.firstDraw ? `${perf.firstDraw.toFixed(0)} ms` : '—'],
    ['S5 移調＋描き直し', perf.transpose ? `${perf.transpose.toFixed(0)} ms` : '—'],
    ['S6 再生開始（音源の準備後）', perf.playStart ? `${perf.playStart.toFixed(0)} ms（音源の準備 ${(perf.audioLoad / 1000).toFixed(1)} 秒）` : '—'],
    ['S7 編集が止まってから保存開始', perf.saveDelay ? `${(perf.saveDelay / 1000).toFixed(2)} 秒` : '—'],
    ['S8 100回くり返し', perf.loop ? perf.loop : '—'],
    ['PDF作成', perf.pdf ? `${(perf.pdf / 1000).toFixed(2)} 秒` : '—'],
  ];
  $('perf').innerHTML = `<table>${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>`;
  perf.bytesEarly = sum(early, 'decodedBodySize'); perf.bytesAll = sum(res, 'decodedBodySize');
}

async function selfTestHooks() {
  // C8: a separate device DB only for the self test (closed and opened again, like a restart).
  // C9: when signed in, the real cloud between two more self-test DBs (device A -> device B).
  const name = `jpl-poc14-selftest-${Date.now()}`;
  let dbL = openLocal(Dexie, name + '-L'); await dbL.open();
  const hooks = { el: $('selftest-host'), names: [name + '-L'] };
  hooks.saveLocal = async (body) => {
    const sL = createSync({ db: dbL, remote: null, device: 'selftest' });
    const rec = await sL.create({ title: 'selftest', body });
    dbL.close(); dbL = openLocal(Dexie, name + '-L'); await dbL.open();
    return (await dbL.phrases.get(rec.id)).body;
  };
  hooks.dbState = async () => (await dbL.phrases.toArray()).map((p) => [p.id, p.rev]);
  const dbs = [() => dbL];
  if (window.__nodeSync) hooks.syncPair = (body, id) => window.__nodeSync(body, id);
  else if (session && remote) {
    const dbA = openLocal(Dexie, name + '-A'); await dbA.open();
    const dbB = openLocal(Dexie, name + '-B'); await dbB.open();
    dbs.push(() => dbA, () => dbB); hooks.names.push(name + '-A', name + '-B');
    const a = createSync({ db: dbA, remote, device: deviceName() + '（検査A）' });
    const b = createSync({ db: dbB, remote, device: deviceName() + '（検査B）' });
    hooks.syncPair = async (body, id) => {
      const rec = await a.create({ title: `${TITLE_PREFIX} 自動検査 ${id} ${Date.now()}`, body });
      let r = await a.syncNow(); if (!r.ok) throw new Error('送れません：' + r.error.kind);
      r = await b.syncNow(); if (!r.ok) throw new Error('取り込めません：' + r.error.kind);
      const got = await dbB.phrases.get(rec.id);
      await a.edit(rec.id, { deleted: true }); await a.syncNow();      // 検査用の行は削除済みにしておく
      if (!got) throw new Error('別の端末に届いていない');
      return got.body;
    };
  }
  hooks.cleanup = async () => { for (const d of dbs) d().close(); for (const n of hooks.names) await Dexie.delete(n); };
  return hooks;
}

async function runAuto({ random = 100, makePdf = true } = {}) {
  const t0 = performance.now();
  if (!document.getElementById('selftest-host')) { const d = document.createElement('div'); d.id = 'selftest-host'; d.style.cssText = 'position:absolute;left:-20000px;top:0;width:920px'; document.body.appendChild(d); }
  await loadPdfParts();
  const hooks = await selfTestHooks();
  hooks.makePdf = makePdf;
  const results = [];
  const finals = {};
  const bytesOf = async (f) => new Uint8Array(await (await fetch('fixtures/' + f)).arrayBuffer());
  for (const entry of manifest.filter((m) => m.kind !== 'bad')) {
    $('auto-msg').textContent = `${entry.id} を検査中…`;
    if (entry.concertOf) hooks.concertRef = CH.read('X01.mxl', await bytesOf('X01.mxl')).score;
    const r = await CH.runOne(entry, await bytesOf(entry.file), hooks);
    delete hooks.concertRef;
    for (const x of r) results.push({ ...x, pdf: undefined });
    finals[entry.id] = r.final;
  }
  // C12 broken files, with a score open and the device DB in use
  const open = finals.X01 || Object.values(finals)[0];
  for (const entry of manifest.filter((m) => m.kind === 'bad')) results.push(await CH.badOne(entry, await bytesOf(entry.file), open, hooks));
  // random edits
  const rnd = { applied: 0, refused: {}, problems: [] };
  if (random) {
    const starts = manifest.filter((m) => m.kind !== 'bad' && !m.concertOf);
    const per = Math.ceil(random / starts.length);
    for (const [k, entry] of starts.entries()) {
      $('auto-msg').textContent = `ランダム編集 ${entry.id}…`;
      const sc = CH.read(entry.file, await bytesOf(entry.file), entry).score;
      const st = CH.randomEdits(sc, per, 1000 + k, { everyN: 25, every: (s) => {
        const mx = CH.mxlCheck(s).result; if (!mx.pass) return '.mxl往復：' + mx.detail;
        const back = JSON.parse(JSON.stringify(s)); if (CH.stable(back) !== CH.stable(s)) return 'JSON往復';
        return null;
      } });
      rnd.applied += st.applied; for (const [c, n] of Object.entries(st.refused)) rnd.refused[c] = (rnd.refused[c] || 0) + n;
      rnd.problems.push(...st.problems.map((p) => `${entry.id} ${p}`));
    }
    results.push({ file: 'ランダム', id: 'R', label: `ランダム編集（${random}回）`, pass: rnd.problems.length === 0, detail: rnd.problems.slice(0, 5).join('\n') || `適用${rnd.applied}回、拒否${Object.entries(rnd.refused).map(([c, n]) => `${c}:${n}`).join('・') || 0}` });
  }
  // S8: edit -> draw -> save, 100 times
  {
    const sc0 = CH.read('X01.mxl', await bytesOf('X01.mxl')).score;
    let sc = sc0; const mem0 = performance.memory ? performance.memory.usedJSHeapSize : null; const times = [];
    const db = hooks;
    for (let i = 0; i < 100; i++) {
      const t = performance.now();
      const ev = sc.events.filter((e) => e.pitch)[i % 20];
      sc = E.apply(sc, { op: 'setPitch', id: ev.id, pitch: { ...ev.pitch, alter: ev.pitch.alter === 1 ? 0 : 1 } }).score;
      S.render(sc, hooks.el, { width: 900 });
      await db.saveLocal({ score: sc, memo: '' });
      times.push(performance.now() - t);
    }
    if (window.gc) window.gc();
    const mem1 = performance.memory ? performance.memory.usedJSHeapSize : null;
    const first = times.slice(0, 10).reduce((a, b) => a + b) / 10, last = times.slice(-10).reduce((a, b) => a + b) / 10;
    perf.loop = `1回 ${first.toFixed(0)}→${last.toFixed(0)} ms（最初と最後の10回の平均）${mem0 ? `、メモリ ${(mem0 / 1048576).toFixed(1)}→${(mem1 / 1048576).toFixed(1)} MB` : ''}`;
    perf.loopTimes = { first, last, mem0, mem1 };
    results.push({ file: 'くり返し', id: 'S8', label: '編集→描画→保存を100回', pass: last < first * 2 + 20, detail: perf.loop });
  }
  await hooks.cleanup();
  hooks.el.replaceChildren();   // the self-test drawing uses the same element ids as the real score
  renderPerf();
  lastAuto = { at: new Date().toISOString(), ms: performance.now() - t0, results, perf: { ...perf }, userAgent: navigator.userAgent, synced: !!hooks.syncPair };
  renderResults(lastAuto);
  const failed = results.filter((r) => r.pass === false).length;
  $('auto-msg').textContent = `${results.length}項目、不合格${failed}（${((performance.now() - t0) / 1000).toFixed(1)} 秒）${hooks.syncPair ? '' : '。C9（同期）はログインすると行います'}`;
  addRecord({ id: 'M1', label: '自動検査', pass: failed === 0, detail: { items: results.length, failed, sync: !!hooks.syncPair, perf: perf.loop, startup: perf.startup } });
  return lastAuto;
}
function renderResults(a) {
  $('results').innerHTML = `<table><tr><th>データ</th><th>項目</th><th>結果</th><th>内容</th></tr>${a.results.map((r) => `<tr><td>${esc(r.file)}</td><td>${esc(r.id)} ${esc(r.label || '')}</td><td>${r.pass ? (r.limited ? '<span class="muted">制限</span>' : '<span class="ok">合格</span>') : '<span class="ng">不合格</span>'}</td><td><pre>${esc(r.detail || '')}</pre></td></tr>`).join('')}</table>`;
}
$('b-auto').addEventListener('click', async () => { $('b-auto').disabled = true; try { await runAuto(); } catch (e) { $('auto-msg').textContent = '検査が止まりました：' + e.message; } finally { $('b-auto').disabled = false; } });
window.__poc14 = { runAuto, perf, state };

// ---- 起動 ----------------------------------------------------------------------
(async () => {
  manifest = await (await fetch('fixtures/manifest.json')).json();
  $('fixture').innerHTML = manifest.filter((m) => m.kind !== 'bad').map((m) => `<option value="${m.id}">${esc(m.id)}　${esc(m.note || '')}</option>`).join('');
  const first = manifest.find((m) => m.id === (params.get('open') || 'X01'));
  $('fixture').value = first.id;
  await openEntry(first);
  window.__ready = true;
  refreshAuth().catch((e) => { $('st-auth').textContent = '確認できません：' + e.message; });
  for (const m of (params.get('mut') || '').split(',').filter(Boolean)) CH.mut.add(m);
  if (params.has('auto')) window.__auto = await runAuto({ random: Number(params.get('random') || 100), makePdf: params.get('pdf') !== '0' });
})();
