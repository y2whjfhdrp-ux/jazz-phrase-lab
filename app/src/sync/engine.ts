// 同期の部品の芯（Phase 2 F1。POC-10の sync.js をTypeScriptに移し、版2の端末のDBに合わせた）。
// - 保存は端末が先（storage/local.ts）。ここは裏でクラウドへ送り、クラウドの変更を取り込む。
// - 送りかけの1件は送信番号と中身ごと outbox に覚える。返事が届かなくても、同じ番号・同じ中身で送り直す（重複しない）。
// - 送るときは「どの版をもとに直したか」を付ける。クラウドが先に進んでいれば、クラウドは競合の版として残す（両方残る）。
// - 送信待ちの編集があるフレーズは、取り込みで上書きしない。
// G1で足すもの：間隔を延ばす再試行・30秒ごとの取り込み・送りかけの競合の片付け・2台の乱数試験。
import { docOf, type LocalInternals, type Raw } from '../storage/local';
import { SyncInfo, type PhraseHead, type StoreStatus, type SyncReason } from '../storage/types';
import { RemoteError, type CloudPhrase, type Remote } from './remote';

export interface SyncEngineOptions {
  local: LocalInternals;
  remote: Remote;
  /** 端末の名前（クラウドの「更新した端末」・競合の版に出す） */
  device: string;
  /** ログイン中か（ログインしていなければ通信しない） */
  signedIn: () => Promise<boolean>;
  /** 保存の後、送るまで待つ時間（ミリ秒） */
  debounceMs?: number;
  /** 失敗したとき、次に試すまでの時間（ミリ秒）。G1で間隔を延ばす方式にする */
  retryMs?: number;
  newId?: () => string;
}

export interface SyncEngine {
  /** 送って取り込む（同時に呼ばれたら1回にまとめる） */
  syncNow(): Promise<{ ok: boolean; reason?: SyncReason }>;
  /** 取り込みだけ（送らない）。ふだんは syncNow を使う */
  pull(): Promise<void>;
  /** 保存の後に呼ぶ：少し待ってから送る */
  schedule(): void;
  /** 起動：すぐ同期し、タブに戻ったとき・通信が戻ったときにも同期する */
  start(): void;
  stop(): void;
  status(): Promise<StoreStatus>;
  /** 最後に送れなかった理由（送れていれば null） */
  lastReason(): SyncReason | null;
  /** 同期の状態が変わったら呼ぶ */
  onChange(f: () => void): () => void;
}

/** 中身の比較（キーの順番を無視する。クラウドのJSONBはキーの順番を変える：POC-14の持ち越し） */
export function sameDoc(a: unknown, b: unknown): boolean {
  return stable(a) === stable(b);
}
function stable(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return '{' + Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + stable(o[k])).join(',') + '}';
  }
  return JSON.stringify(v);
}

const syncOf = (raw: Raw | undefined): SyncInfo | null => {
  const s = SyncInfo.safeParse(raw?.sync);
  return s.success ? s.data : null;
};

const reasonOf = (e: unknown): SyncReason => {
  if (e instanceof RemoteError) return e.reason === 'bad' || e.reason === 'server' ? 'unreachable' : e.reason;
  return 'unreachable';
};

export function createSyncEngine(o: SyncEngineOptions): SyncEngine {
  const { db, put } = o.local;
  const newId = o.newId ?? (() => crypto.randomUUID());
  const debounceMs = o.debounceMs ?? 1000;
  const retryMs = o.retryMs ?? 15000;
  let running: Promise<{ ok: boolean; reason?: SyncReason }> | null = null;
  let again = false;
  let reason: SyncReason | null = null;
  let debounce: ReturnType<typeof setTimeout> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let started = false;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((f) => f());

  /** クラウドの1件を端末の形にする（同期の記録は取り込みの印） */
  const fromCloud = (row: CloudPhrase, conflict: boolean): Raw => ({
    ...row.doc,
    id: row.id,
    sync: { rev: row.rev, dirty: false, pendingOp: null, conflict, from: 'cloud' },
  });

  async function prepare(id: string) {
    return db.transaction('rw', [db.phrases, db.heads, db.outbox], async () => {
      const raw = await db.phrases.get(id);
      const s = syncOf(raw);
      if (!raw || !s || s.outdated) return null;
      if (s.pendingOp) {
        // 送りかけがあれば、まず同じ番号・同じ中身で送り直す
        const row = await db.outbox.get(s.pendingOp);
        if (row?.doc) return row;
      }
      if (!s.dirty) return null;
      const row = { op: newId(), id, rev: s.rev, doc: docOf(raw) };
      await db.outbox.put(row);
      await put({ ...raw, sync: { ...s, pendingOp: row.op } });
      return row;
    });
  }

  async function pushOne(id: string): Promise<boolean> {
    const p = await prepare(id);
    if (!p || !p.doc) return false;
    const res = await o.remote.push({ op: p.op, id, baseRev: p.rev, doc: p.doc, device: o.device });
    // 自分の送信の後に変わっていなければ、送信待ちを外す（送っている間に直していたら、送信待ちのまま）
    const finish = async (change: (raw: Raw, s: SyncInfo, same: boolean) => Raw) =>
      db.transaction('rw', [db.phrases, db.heads, db.outbox, db.conflicts], async () => {
        await db.outbox.delete(p.op);
        const raw = await db.phrases.get(id);
        const s = syncOf(raw);
        if (!raw || !s || s.pendingOp !== p.op) return;
        await put(change(raw, s, sameDoc(docOf(raw), p.doc)));
      });
    if (res.status === 'applied') {
      await finish((raw, s, same) => ({ ...raw, sync: { ...s, rev: res.rev, pendingOp: null, dirty: !same, from: 'me' } }));
    } else if (res.status === 'conflict') {
      // クラウドは送った中身を競合の版として残した。端末にはクラウドの今の版を出し、「競合あり」にする
      // （送っている間にさらに直していたら、その編集は送信待ちのまま残る：次に送ると、また競合の版になる。消えない）
      const server = await o.remote.get(id);
      await db.conflicts.put({ conflictId: res.conflict_id, phraseId: id, baseRev: p.rev, serverRev: res.rev, doc: p.doc, device: o.device, resolved: false });
      await finish((raw, s, same) => (same && server ? fromCloud(server, true) : { ...raw, sync: { ...s, pendingOp: null, conflict: true } }));
    } else {
      // 古い版のアプリ：クラウドは断った。端末の編集は残し、アプリの更新を待つ
      await finish((raw, s) => ({ ...raw, sync: { ...s, pendingOp: null, outdated: true } }));
      reason = 'outdated';
    }
    return true;
  }

  async function pushAll() {
    const waiting = (await db.heads.toArray()).filter((h: PhraseHead) => h.sync !== 'synced').map((h) => h.id);
    for (const id of waiting) {
      // 送り直しの後に新しい編集がもう1回分あることがある
      for (let round = 0; round < 3; round++) {
        if (!(await pushOne(id))) break;
      }
    }
  }

  async function pull() {
    for (let guard = 0; guard < 1000; guard++) {
      const cursor = Number((await db.meta.get('cursor'))?.value ?? 0);
      const res = await o.remote.pull(cursor, 200);
      await db.transaction('rw', [db.phrases, db.heads, db.conflicts, db.meta], async () => {
        for (const row of res.phrases) {
          const raw = await db.phrases.get(row.id);
          const s = syncOf(raw);
          if (raw && s && (s.dirty || s.pendingOp)) continue;
          if (raw && s && s.rev >= row.rev) continue;
          await put(fromCloud(row, s?.conflict ?? false));
        }
        const touched = new Set<string>();
        for (const c of res.conflicts) {
          await db.conflicts.put({
            conflictId: c.id,
            phraseId: c.phrase_id,
            baseRev: c.base_rev,
            serverRev: c.server_rev,
            doc: c.doc,
            device: c.device ?? '',
            resolved: c.resolved,
            createdAt: c.created_at,
          });
          touched.add(c.phrase_id);
        }
        // 競合の印は「片付いていない競合の版があるか」で決める
        for (const id of touched) {
          const open = (await db.conflicts.where('phraseId').equals(id).toArray()).some((c) => !c.resolved);
          const raw = await db.phrases.get(id);
          const s = syncOf(raw);
          if (raw && s && s.conflict !== open) await put({ ...raw, sync: { ...s, conflict: open } });
        }
        await db.meta.put({ key: 'cursor', value: res.cursor });
      });
      if (!res.more) break;
    }
  }

  const later = () => {
    clearTimeout(retry);
    if (started) retry = setTimeout(() => void syncNow(), retryMs);
  };

  function syncNow() {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      try {
        if (!(await o.signedIn())) {
          reason = 'signed-out';
          return { ok: false, reason };
        }
        do {
          again = false;
          if (reason !== 'outdated') reason = null;
          await pushAll();
          await pull();
        } while (again);
        if (reason === 'outdated') return { ok: false, reason };
        return { ok: true };
      } catch (e) {
        reason = reasonOf(e);
        console.warn('同期できませんでした', e);
        later();
        return { ok: false, reason };
      } finally {
        running = null;
        emit();
      }
    })();
    return running;
  }

  const onVisible = () => {
    if (document.visibilityState === 'visible') void syncNow();
  };
  const onOnline = () => void syncNow();

  return {
    syncNow,
    pull,
    schedule() {
      clearTimeout(debounce);
      debounce = setTimeout(() => void syncNow(), debounceMs);
    },
    start() {
      if (started) return;
      started = true;
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
      if (typeof window !== 'undefined') window.addEventListener('online', onOnline);
      void syncNow();
    },
    stop() {
      started = false;
      clearTimeout(debounce);
      clearTimeout(retry);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
      if (typeof window !== 'undefined') window.removeEventListener('online', onOnline);
    },
    async status() {
      const heads = await db.heads.toArray();
      const conflicts = heads.filter((h) => h.sync === 'conflict').length;
      const pending = heads.filter((h) => h.sync === 'pending').length;
      if (conflicts) return { kind: 'conflict', count: conflicts };
      if (pending || reason) return { kind: 'pending', count: pending, ...(reason ? { reason } : {}) };
      return { kind: 'synced' };
    },
    lastReason: () => reason,
    onChange(f) {
      listeners.add(f);
      return () => listeners.delete(f);
    },
  };
}

