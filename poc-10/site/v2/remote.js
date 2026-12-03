// POC-10: the cloud side for sync.js, through supabase-js.
// Also: counts bytes sent/received (POC-11 simple measurement), the
// "stop the network (simulated)" switch, and sorting errors into kinds the
// page can explain in plain words.
import { RemoteError } from './sync.js';

const PAUSED_STATUS = new Set([540, 502, 503, 520, 521, 522, 523, 530]);

export function createMeter() {
  const m = { requests: 0, sent: 0, received: 0, byKind: {} };
  m.add = (kind, sent, received) => {
    m.requests++;
    m.sent += sent;
    m.received += received;
    const k = (m.byKind[kind] = m.byKind[kind] || { n: 0, sent: 0, received: 0, maxSent: 0, maxReceived: 0 });
    k.n++; k.sent += sent; k.received += received;
    k.maxSent = Math.max(k.maxSent, sent); k.maxReceived = Math.max(k.maxReceived, received);
  };
  m.reset = () => { m.requests = 0; m.sent = 0; m.received = 0; m.byKind = {}; };
  return m;
}

const enc = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
const byteLen = (s) => (s == null ? 0 : enc ? enc.encode(String(s)).length : String(s).length);

// A fetch for supabase-js: honours the simulated switch, measures sizes and
// remembers the last raw failure (for the report: what does a paused project return?).
export function makeFetch({ isBlocked, meter, onRaw }) {
  return async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    const kind = (url.match(/\/rest\/v1\/(?:rpc\/)?([a-z0-9_]+)/) || url.match(/\/(auth)\/v1\//) || [])[1] || 'other';
    if (isBlocked()) {
      onRaw && onRaw({ kind, simulated: true, message: 'blocked by the test switch' });
      throw new TypeError('Failed to fetch (通信を止める：疑似)');
    }
    let res;
    try {
      res = await fetch(input, init);
    } catch (e) {
      onRaw && onRaw({ kind, network: true, name: e && e.name, message: String(e && e.message || e) });
      throw e;
    }
    try {
      const text = await res.clone().text();
      meter && meter.add(kind, byteLen(init.body), byteLen(text));
      if (!res.ok) onRaw && onRaw({ kind, status: res.status, body: text.slice(0, 300) });
    } catch (e) { /* measuring must never break the app */ }
    return res;
  };
}

export function classify(error, status) {
  const msg = String((error && (error.message || error.details || error.hint)) || '');
  const code = error && error.code;
  const online = typeof navigator === 'undefined' || navigator.onLine !== false;
  if (/Failed to fetch|Load failed|NetworkError|network|fetch/i.test(msg) && !status) {
    return new RemoteError(online ? 'unreachable' : 'offline', msg, { status, code });
  }
  // Right after "Restore project" the API is up but has not loaded our functions yet.
  if (code === 'PGRST202' || code === 'PGRST205' || code === 'PGRST002' || (status === 404 && /schema cache/i.test(msg))) {
    return new RemoteError('restoring', msg, { status, code });
  }
  if (PAUSED_STATUS.has(status)) return new RemoteError('paused', msg || `HTTP ${status}`, { status, code });
  if (status === 401 || code === 'PGRST301' || code === 'PGRST303' || /JWT|token/i.test(msg)) return new RemoteError('auth', msg, { status, code });
  if (code === '42501' || status === 403) return new RemoteError('denied', msg, { status, code });
  if (code === '22023' || status === 400) return new RemoteError('bad', msg, { status, code });
  if (!status) return new RemoteError(online ? 'unreachable' : 'offline', msg || 'no answer', { status, code });
  return new RemoteError('server', msg || `HTTP ${status}`, { status, code });
}

export function createRemote(sb) {
  async function rpc(fn, args) {
    let r;
    try {
      r = await sb.rpc(fn, args);
    } catch (e) {
      throw classify(e, 0);
    }
    if (r.error) throw classify(r.error, r.status);
    return r.data;
  }
  return {
    push: (a) => rpc('poc10_push', a),
    resolve: (a) => rpc('poc10_resolve', a),
    pull: (after, limit) => rpc('poc10_pull', { p_after: after, p_limit: limit }),
    usage: () => rpc('poc10_usage', {}),
    async fetchPhrase(id) {
      let r;
      try {
        r = await sb.from('poc10_phrases').select('*').eq('id', id);
      } catch (e) {
        throw classify(e, 0);
      }
      if (r.error) throw classify(r.error, r.status);
      return (r.data && r.data[0]) || null;
    },
  };
}

export const KIND_TEXT = {
  offline: 'オフラインです（電波・Wi-Fiを確かめてください）。編集はこの端末に保存済みで、つながったら自動で送ります。',
  unreachable: 'クラウドに届きません（Supabaseが休止中の可能性）。編集はこの端末に保存済みです。1週間使わないと休止します。管理画面で「Restore project」を押すと再開します。',
  paused: 'クラウドが休止中のようです。編集はこの端末に保存済みです。Supabaseの管理画面で「Restore project」を押すと、数分で再開し、自動で送ります。',
  restoring: 'クラウドが休止から再開している途中のようです。編集はこの端末に保存済みで、準備が終われば（数分）自動で送ります。',
  auth: 'ログインの確認ができません（期限切れかも）。編集はこの端末に保存済みです。もう一度ログインしてください。',
  denied: 'このアカウントは許可されていません（許可リストにない）。',
  bad: '送った内容が受け付けられませんでした。',
  server: 'クラウドでエラーが起きました。少し待って自動で再試行します。',
};
