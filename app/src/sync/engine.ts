// 同期の部品の芯（Phase 2 F1。POC-10の sync.js をTypeScriptに移し、版2の端末のDBに合わせた）。
// - 保存は端末が先（storage/local.ts）。ここは裏でクラウドへ送り、クラウドの変更を取り込む。
// - 送りかけの1件は送信番号と中身ごと outbox に覚える。返事が届かなくても、同じ番号・同じ中身で送り直す（重複しない）。
// - 送るときは「どの版をもとに直したか」を付ける。クラウドが先に進んでいれば、クラウドは競合の版として残す（両方残る）。
// - 送信待ちの編集があるフレーズは、取り込みで上書きしない。
// G1で足したもの：
// - 失敗したら間隔を延ばして送り直す（2秒→4秒→…→60秒。成功したら2秒に戻す）。ログイン切れ・未許可・要更新は自動では送り直さない
// - 画面が見えている間は30秒ごとに取り込む（裏のタブでは止める）
// - 打っている途中に送った版が競合になり、さらに新しい競合の版ができたら、古いほうを自動で片付ける（POC-10の実機で見つけた件）
// - 自分より新しい版のデータが届いたら知らせる（onNewer。設計§3.3の④）
// G2で足したもの：
// - 競合の採用（resolve）：まず送って取り込み、つながっていて送信待ちがないときだけクラウドで選ぶ（2026-12-07 判断点①）
// - 今の版をだれが作ったか（sync.by：端末の名前）と、競合の版の日時を覚える（見比べの画面に出す）
// - 別の端末がたまたま同じ変更をして競合になったら（両方でゴミ箱に入れた等）、見比べても同じなので自動で片付ける
import { docOf, type LocalInternals, type Raw } from '../storage/local';
import { SCHEMA, SyncInfo, type PhraseHead, type StoreStatus, type SyncReason } from '../storage/types';
import { REASON_TEXT, RemoteError, type CloudPhrase, type Remote } from './remote';

export interface SyncEngineOptions {
  local: LocalInternals;
  remote: Remote;
  /** 端末の名前（クラウドの「更新した端末」・競合の版に出す） */
  device: string;
  /** ログイン中か（ログインしていなければ通信しない） */
  signedIn: () => Promise<boolean>;
  /** 保存の後、送るまで待つ時間（ミリ秒） */
  debounceMs?: number;
  /** 失敗したとき、最初に待つ時間（ミリ秒）。続けて失敗するたびに2倍にする */
  retryMinMs?: number;
  /** 待つ時間の上限（ミリ秒） */
  retryMaxMs?: number;
  /** 画面が見えている間の取り込みの間隔（ミリ秒）。0なら取り込みの見回りをしない */
  pollMs?: number;
  /** 自分より新しい版のアプリで保存されたデータが届いたとき（新しい版のアプリが公開されている） */
  onNewer?: () => void;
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
  /** 次に自動で送り直す時刻（Date.now() の値）。予定がなければ null */
  retryAt(): number | null;
  /** 待たずに今すぐ送る（待ち時間を最初に戻す） */
  retryNow(): Promise<{ ok: boolean; reason?: SyncReason }>;
  /** 同期の状態が変わったら呼ぶ */
  onChange(f: () => void): () => void;
  /** 競合の採用（PhraseStore.resolve の中身。G2） */
  resolve(conflictId: string, keep: 'current' | 'other', seenRev: number): Promise<void>;
}

/** 採用を断った理由（画面にそのまま出す） */
export class ResolveError extends Error {}
export const RESOLVE_STALE = '見ている間に、いまの版が変わりました。もう一度見比べてから選んでください';
export const RESOLVE_PENDING = 'この端末の編集がまだクラウドに届いていません。届いてからもう一度押してください';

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

/** 保存日時を除いた中身が同じか（同じ変更を別々の端末でした） */
function sameContent(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const { updatedAt: _a, ...x } = a;
  const { updatedAt: _b, ...y } = b;
  return sameDoc(x, y);
}

const syncOf = (raw: Raw | undefined): SyncInfo | null => {
  const s = SyncInfo.safeParse(raw?.sync);
  return s.success ? s.data : null;
};

/** 自動では送り直さない理由（ログインし直す・許可を足す・アプリを更新するまで、何度送っても同じ） */
export const NO_AUTO_RETRY: ReadonlySet<SyncReason> = new Set<SyncReason>(['signed-out', 'not-allowed', 'outdated']);

/** n回続けて失敗した後に待つ時間：最初の時間から2倍ずつ、上限まで */
export function backoff(failures: number, minMs: number, maxMs: number): number {
  return Math.min(maxMs, minMs * 2 ** Math.max(0, Math.min(failures - 1, 30)));
}

const reasonOf = (e: unknown): SyncReason => {
  if (e instanceof RemoteError) return e.reason === 'bad' || e.reason === 'server' ? 'unreachable' : e.reason;
  return 'unreachable';
};

export function createSyncEngine(o: SyncEngineOptions): SyncEngine {
  const { db, put } = o.local;
  const newId = o.newId ?? (() => crypto.randomUUID());
  const debounceMs = o.debounceMs ?? 1000;
  const retryMinMs = o.retryMinMs ?? 2000;
  const retryMaxMs = o.retryMaxMs ?? 60000;
  const pollMs = o.pollMs ?? 30000;
  let failures = 0;
  let retryAt: number | null = null;
  let poll: ReturnType<typeof setInterval> | undefined;
  let running: Promise<{ ok: boolean; reason?: SyncReason }> | null = null;
  let again = false;
  let reason: SyncReason | null = null;
  let debounce: ReturnType<typeof setTimeout> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let started = false;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((f) => f());

  let newerSeen = false;
  const noticeNewer = (schema: number) => {
    if (schema > SCHEMA && !newerSeen) {
      newerSeen = true;
      o.onNewer?.();
    }
  };

  /** クラウドの1件を端末の形にする（同期の記録は取り込みの印） */
  const fromCloud = (row: CloudPhrase, conflict: boolean): Raw => ({
    ...row.doc,
    id: row.id,
    sync: { rev: row.rev, dirty: false, pendingOp: null, conflict, from: 'cloud', ...(row.updated_by ? { by: row.updated_by } : {}) },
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
    const finish = async (change: (raw: Raw, s: SyncInfo, same: boolean) => Raw, also?: () => Promise<void>) =>
      db.transaction('rw', [db.phrases, db.heads, db.outbox, db.conflicts, db.meta], async () => {
        await db.outbox.delete(p.op);
        await also?.();
        const raw = await db.phrases.get(id);
        const s = syncOf(raw);
        if (!raw || !s || s.pendingOp !== p.op) return;
        await put(change(raw, s, sameDoc(docOf(raw), p.doc)));
      });
    if (res.status === 'applied') {
      // 同じ番号の送り直し（返事が届かなかった送信）の答えは、そのときの版。待っている間に別の端末が直していても、
      // 取り込みは送信待ちのこのフレーズを飛ばして先へ進んでいるので、1件だけ読み直して取り戻す。
      // 読み直しも届かないことがあるので、「読み直す」印を同じ書き込みで残し、読めるまで毎回の同期で試す
      await finish(
        (raw, s, same) => ({ ...raw, sync: { ...s, rev: res.rev, pendingOp: null, dirty: !same, from: 'me', by: o.device } }),
        res.replay ? () => addRecheck(id) : undefined,
      );
      if (res.replay) await recheckAll();
    } else if (res.status === 'conflict') {
      // クラウドは送った中身を競合の版として残した。端末にはクラウドの今の版を出し、「競合あり」にする
      // （送っている間にさらに直していたら、その編集は送信待ちのまま残る：次に送ると、また競合の版になる。消えない）
      // 打っている途中に送った版（supersedes）は、今回の版に全部含まれるので、古いほうを片付ける
      const server = await o.remote.get(id);
      // 別の端末がたまたま同じ変更をしていた（両方でゴミ箱に入れた等）：見比べても同じなので、競合の版は自動で片付ける（G2）
      const dup = !!server && sameContent(server.doc, p.doc);
      if (dup) retire.add(res.conflict_id);
      await db.conflicts.put({ conflictId: res.conflict_id, phraseId: id, baseRev: p.rev, serverRev: res.rev, doc: p.doc, device: o.device, resolved: false, createdAt: new Date().toISOString() });
      await finish((raw, s, same) => {
        const old = typeof s.supersedes === 'string' && s.supersedes !== res.conflict_id ? s.supersedes : null;
        if (old) retire.add(old);
        if (same && server) return fromCloud(server, true);
        return { ...raw, sync: { ...s, pendingOp: null, conflict: true, supersedes: res.conflict_id } };
      });
      await markRetired();
      if (dup) await db.transaction('rw', [db.phrases, db.heads, db.conflicts], () => markConflict(id));
    } else {
      // 古い版のアプリ：クラウドは断った。端末の編集は残し、アプリの更新を待つ
      await finish((raw, s) => ({ ...raw, sync: { ...s, pendingOp: null, outdated: true } }));
      reason = 'outdated';
    }
    return true;
  }

  /** 片付ける競合の版（finish の中で集め、markRetired で端末に印を付ける） */
  const retire = new Set<string>();
  async function markRetired() {
    if (!retire.size) return;
    const ids = [...retire];
    retire.clear();
    await db.transaction('rw', [db.conflicts], async () => {
      for (const conflictId of ids) {
        const c = await db.conflicts.get(conflictId);
        if (!c || (c.resolved && !c.retireOp)) continue;
        await db.conflicts.put({ ...c, resolved: true, retireOp: (c.retireOp as string | undefined) ?? newId() });
      }
    });
  }
  /** 端末で片付けた印のある競合の版を、クラウドでも片付ける（クラウドの今の版を残す）。届かなければ次の機会にもう一度 */
  async function sendRetired() {
    const rows = (await db.conflicts.toArray()).filter((c) => typeof c.retireOp === 'string');
    for (const c of rows) {
      await o.remote.resolve({ op: c.retireOp as string, conflictId: c.conflictId, keep: 'current', baseRev: 0, device: o.device });
      await db.transaction('rw', [db.conflicts], async () => {
        const now = await db.conflicts.get(c.conflictId);
        if (now) {
          const { retireOp: _r, ...rest } = now;
          await db.conflicts.put({ ...rest, conflictId: now.conflictId, phraseId: now.phraseId, resolved: true });
        }
      });
    }
  }

  /** 読み直す印（meta の recheck：フレーズのidの一覧）。トランザクションの中で呼ぶ */
  async function addRecheck(id: string) {
    const ids = ((await db.meta.get('recheck'))?.value as string[] | undefined) ?? [];
    if (!ids.includes(id)) await db.meta.put({ key: 'recheck', value: [...ids, id] });
  }
  /** 印のあるフレーズをクラウドから読み直し、端末より進んでいれば取り込む（送信待ちになっていれば上書きしない） */
  async function recheckAll() {
    const ids = ((await db.meta.get('recheck'))?.value as string[] | undefined) ?? [];
    for (const id of ids) {
      const row = await o.remote.get(id);
      if (row) noticeNewer(row.schema);
      await db.transaction('rw', [db.phrases, db.heads, db.meta], async () => {
        const raw = await db.phrases.get(id);
        const s = syncOf(raw);
        if (row && raw && s && !s.dirty && !s.pendingOp && s.rev < row.rev) await put(fromCloud(row, s.conflict));
        const now = ((await db.meta.get('recheck'))?.value as string[] | undefined) ?? [];
        await db.meta.put({ key: 'recheck', value: now.filter((x) => x !== id) });
      });
    }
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
          noticeNewer(row.schema);
          const raw = await db.phrases.get(row.id);
          const s = syncOf(raw);
          if (raw && s && (s.dirty || s.pendingOp)) continue;
          if (raw && s && s.rev >= row.rev) continue;
          await put(fromCloud(row, s?.conflict ?? false));
        }
        const touched = new Set<string>();
        for (const c of res.conflicts) {
          // 端末で片付けた印があり、クラウドにまだ届いていなければ、片付けた印のまま
          const mine = await db.conflicts.get(c.id);
          const retireOp = !c.resolved && typeof mine?.retireOp === 'string' ? mine.retireOp : undefined;
          await db.conflicts.put({
            ...(retireOp ? { retireOp } : {}),
            conflictId: c.id,
            phraseId: c.phrase_id,
            baseRev: c.base_rev,
            serverRev: c.server_rev,
            doc: c.doc,
            device: c.device ?? '',
            resolved: c.resolved || !!retireOp,
            createdAt: c.created_at,
          });
          touched.add(c.phrase_id);
        }
        // 競合の印は「片付いていない競合の版があるか」で決める
        for (const id of touched) await markConflict(id);
        await db.meta.put({ key: 'cursor', value: res.cursor });
      });
      if (!res.more) break;
    }
  }

  /** 失敗したとき：間隔を延ばして送り直す予定を立てる（自動で送り直さない理由なら立てない） */
  const later = (why: SyncReason) => {
    clearTimeout(retry);
    retryAt = null;
    if (!started || NO_AUTO_RETRY.has(why)) return;
    failures++;
    const wait = backoff(failures, retryMinMs, retryMaxMs);
    retryAt = Date.now() + wait;
    retry = setTimeout(() => {
      retryAt = null;
      void syncNow();
    }, wait);
  };
  const succeeded = () => {
    failures = 0;
    clearTimeout(retry);
    retryAt = null;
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
          later(reason);
          return { ok: false, reason };
        }
        // 前の理由は、送れたと分かるまで残す（送っている最中に表示から理由が消えないように。G1）
        do {
          again = false;
          await pushAll();
          await sendRetired();
          await recheckAll();
          await pull();
        } while (again);
        if (reason !== 'outdated') reason = null;
        succeeded();
        if (reason === 'outdated') return { ok: false, reason };
        return { ok: true };
      } catch (e) {
        reason = reasonOf(e);
        console.warn('同期できませんでした', e);
        later(reason);
        return { ok: false, reason };
      } finally {
        running = null;
        emit();
      }
    })();
    return running;
  }

  const visible = () => typeof document === 'undefined' || document.visibilityState === 'visible';
  const onVisible = () => {
    if (visible()) void syncNow();
  };
  /** 30秒ごとの見回り：画面が見えていて、送り直しを待っていないときだけ（待っている間は送り直しの予定に任せる） */
  const onPoll = () => {
    if (visible() && retryAt === null && !running) void syncNow();
  };
  // 通信が戻ったら、送り直しの待ち時間を最初に戻してすぐ送る
  const onOnline = () => {
    succeeded();
    void syncNow();
  };

  /** 競合の印を「片付いていない競合の版があるか」で付け直す（トランザクションの中で呼ぶ） */
  async function markConflict(id: string) {
    const open = (await db.conflicts.where('phraseId').equals(id).toArray()).some((c) => !c.resolved);
    const raw = await db.phrases.get(id);
    const s = syncOf(raw);
    if (raw && s && s.conflict !== open) await put({ ...raw, sync: { ...s, conflict: open } });
  }

  async function resolve(conflictId: string, keep: 'current' | 'other', seenRev: number) {
    // まず送って取り込む（この端末の送信待ちを先に届け、最新の競合の版・今の版を知る）
    const r = await syncNow();
    if (!r.ok && r.reason !== 'outdated')
      throw new ResolveError(`通信がつながっていないので、今は選べません（${REASON_TEXT[r.reason ?? 'unreachable']}）。つながってからもう一度押してください`);
    const c = await db.conflicts.get(conflictId);
    if (!c || c.resolved) return; // もう片付いている（別の端末で選んだ）
    const s = syncOf(await db.phrases.get(c.phraseId));
    if (s && (s.dirty || s.pendingOp)) throw new ResolveError(RESOLVE_PENDING);
    if (s && s.rev !== seenRev) throw new ResolveError(RESOLVE_STALE);
    let res: Record<string, unknown>;
    try {
      res = await o.remote.resolve({ op: newId(), conflictId, keep: keep === 'other' ? 'conflict' : 'current', baseRev: seenRev, device: o.device });
    } catch (e) {
      throw new ResolveError(`クラウドに届きませんでした（${REASON_TEXT[reasonOf(e)]}）。もう一度押してください`);
    }
    if (res.status === 'stale') {
      await syncNow();
      throw new ResolveError(RESOLVE_STALE);
    }
    if (res.status === 'outdated') throw new ResolveError('いまの版は新しい版のアプリで保存されています。アプリを更新してから選んでください');
    // resolved（選べた）・already（別の端末で先に選ばれていた）：端末でも片付けて、クラウドの今の版を取り込む
    await db.transaction('rw', [db.phrases, db.heads, db.conflicts], async () => {
      const now = await db.conflicts.get(conflictId);
      if (now) await db.conflicts.put({ ...now, resolved: true });
      await markConflict(c.phraseId);
    });
    emit();
    await syncNow();
  }

  return {
    resolve,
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
      if (pollMs > 0) poll = setInterval(onPoll, pollMs);
      void syncNow();
    },
    stop() {
      started = false;
      clearTimeout(debounce);
      clearTimeout(retry);
      clearInterval(poll);
      retryAt = null;
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
      if (typeof window !== 'undefined') window.removeEventListener('online', onOnline);
    },
    async status() {
      const heads = await db.heads.toArray();
      const conflicts = heads.filter((h) => h.sync === 'conflict').length;
      const pending = heads.filter((h) => h.sync === 'pending').length;
      if (conflicts) return { kind: 'conflict', count: conflicts };
      if (pending || reason) return { kind: 'pending', count: pending, ...(reason ? { reason } : {}), ...(retryAt !== null ? { retryAt } : {}) };
      return { kind: 'synced' };
    },
    lastReason: () => reason,
    retryAt: () => retryAt,
    retryNow() {
      succeeded();
      return syncNow();
    },
    onChange(f) {
      listeners.add(f);
      return () => listeners.delete(f);
    },
  };
}

