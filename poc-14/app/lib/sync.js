// POC-10 save and sync engine. No imports: the page passes Dexie in, and the
// Node tests pass Dexie + fake-indexeddb in, so both run exactly this file.
//
// Local database (IndexedDB through Dexie)
//   phrases   : one row per phrase, the device's working copy
//               { id, title, body, deleted, serverVersion, dirty (0|1), rev,
//                 pending (the save in flight, or null), localUpdatedAt, ... }
//   conflicts : conflict copies seen by this device (from the cloud or just made)
//   meta      : { key, value } e.g. the pull cursor
//
// Rules
//   * edit() writes the device first and marks the phrase dirty. Nothing is lost
//     if the network is down.
//   * A save in flight is remembered as "pending" (op id + exactly what was sent).
//     If the answer is lost, the SAME op is sent again first, so the cloud can
//     answer "already done" instead of making a duplicate or a self-conflict.
//   * A save says which cloud version it was based on (serverVersion). If the
//     cloud has moved on, the cloud keeps our content as a conflict copy.
//   * pull() never overwrites a phrase that has unsent edits.

export const DB_SCHEMA = {
  1: { phrases: 'id, dirty', conflicts: 'id, phraseId, resolved', meta: 'key' },
  2: { phrases: 'id, dirty, localUpdatedAt', conflicts: 'id, phraseId, resolved', meta: 'key' },
};

export function countNotes(body) {
  const ev = body && body.score && Array.isArray(body.score.events) ? body.score.events : [];
  return ev.filter((e) => e && !e.rest).length;
}

// dbVersion 1 = "old app", 2 = "updated app" (adds an index and a derived field).
export function openLocal(Dexie, name, { dbVersion = 2, dexieOptions } = {}) {
  const db = new Dexie(name, dexieOptions);
  db.version(1).stores(DB_SCHEMA[1]);
  if (dbVersion >= 2) {
    db.version(2).stores(DB_SCHEMA[2]).upgrade((tx) =>
      tx.table('phrases').toCollection().modify((p) => {
        p.noteCount = countNotes(p.body);
        if (!p.localUpdatedAt) p.localUpdatedAt = 0;
      }));
  }
  return db;
}

export class RemoteError extends Error {
  // kind: offline | unreachable | paused | auth | denied | bad | server
  constructor(kind, detail, extra = {}) {
    super(`${kind}: ${detail}`);
    this.kind = kind;
    this.detail = detail;
    Object.assign(this, extra);
  }
}

const newId = () => (globalThis.crypto && globalThis.crypto.randomUUID ? globalThis.crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  }));

export function createSync({ db, remote, device = 'device', now = () => Date.now(), log = () => {} }) {
  const dev = () => (typeof device === 'function' ? device() : device);
  const state = { running: null, again: false, lastError: null, lastOkAt: 0, lastPullAt: 0 };
  const listeners = new Set();
  const emit = () => listeners.forEach((f) => { try { f(); } catch (e) { /* ignore */ } });

  async function getMeta(key, fallback) {
    const r = await db.meta.get(key);
    return r ? r.value : fallback;
  }

  // ---- local edits ---------------------------------------------------------
  async function create({ title = '', body }) {
    const id = newId();
    const rec = {
      id, title, body, deleted: false, serverVersion: 0, dirty: 1, rev: 1, pending: null,
      localUpdatedAt: now(), noteCount: countNotes(body), updatedBy: dev(),
    };
    await db.phrases.put(rec);
    emit();
    return rec;
  }

  async function edit(id, change) {
    let out = null;
    await db.transaction('rw', db.phrases, async () => {
      const rec = await db.phrases.get(id);
      if (!rec) throw new Error('no such phrase ' + id);
      if ('title' in change) rec.title = change.title;
      if ('body' in change) { rec.body = change.body; rec.noteCount = countNotes(change.body); }
      if ('deleted' in change) rec.deleted = !!change.deleted;
      rec.rev = (rec.rev || 0) + 1;
      rec.dirty = 1;
      rec.localUpdatedAt = now();
      rec.updatedBy = dev();
      await db.phrases.put(rec);
      out = rec;
    });
    emit();
    return out;
  }

  // ---- push ----------------------------------------------------------------
  async function preparePending(id) {
    let pending = null;
    await db.transaction('rw', db.phrases, async () => {
      const rec = await db.phrases.get(id);
      if (!rec || !rec.dirty) return;
      if (rec.pending) { pending = rec.pending; return; }      // resend the same op first
      rec.pending = {
        opId: newId(), rev: rec.rev, base: rec.serverVersion,
        title: rec.title, body: rec.body, deleted: !!rec.deleted,
      };
      await db.phrases.put(rec);
      pending = rec.pending;
    });
    return pending;
  }

  async function pushOne(id) {
    const p = await preparePending(id);
    if (!p) return null;
    const res = await remote.push({
      p_op_id: p.opId, p_id: id, p_base_version: p.base,
      p_title: p.title, p_body: p.body, p_deleted: p.deleted, p_device: dev(),
    });
    if (res.status === 'applied') {
      await db.transaction('rw', db.phrases, async () => {
        const rec = await db.phrases.get(id);
        if (!rec || !rec.pending || rec.pending.opId !== p.opId) return;
        rec.serverVersion = res.version;
        rec.pending = null;
        if (rec.rev === p.rev) rec.dirty = 0;                  // edited while sending? keep dirty
        await db.phrases.put(rec);
      });
      log({ t: 'push', id, status: 'applied', version: res.version, replay: !!res.replay });
    } else if (res.status === 'conflict') {
      // The cloud kept what we sent as a conflict copy. Show the cloud version
      // here (unless the person kept editing: then keep their newer edits dirty,
      // they will become another conflict copy and nothing is lost).
      const server = await remote.fetchPhrase(id);
      let retire = null;
      await db.transaction('rw', db.phrases, db.conflicts, async () => {
        const known = await db.conflicts.get(res.conflict_id);
        if (!known) {
          await db.conflicts.put({
            id: res.conflict_id, phraseId: id, title: p.title, body: p.body, deleted: p.deleted,
            baseVersion: p.base, serverVersion: res.version, device: dev(), resolved: 0, createdAt: now(),
          });
        }
        const rec = await db.phrases.get(id);
        if (!rec || !rec.pending || rec.pending.opId !== p.opId) return;
        rec.pending = null;
        // A copy sent half-way through typing is replaced by the newer copy:
        // the older one is settled automatically (it stays in the cloud).
        if (rec.supersedes && rec.supersedes !== res.conflict_id) retire = rec.supersedes;
        if (rec.rev === p.rev) {
          rec.dirty = 0;
          rec.supersedes = null;
          if (server) applyServerRow(rec, server);
          else rec.serverVersion = res.version;
        } else {
          rec.supersedes = res.conflict_id;                    // newer edits will make a newer copy
        }
        await db.phrases.put(rec);
      });
      log({ t: 'push', id, status: 'conflict', conflict: res.conflict_id, replay: !!res.replay });
      if (retire) await retireConflict(retire);
    } else {
      throw new RemoteError('server', 'unexpected answer ' + JSON.stringify(res));
    }
    return res;
  }

  function applyServerRow(rec, row) {
    rec.title = row.title;
    rec.body = row.body;
    rec.deleted = !!row.deleted;
    rec.serverVersion = row.version;
    rec.serverUpdatedAt = row.updated_at;
    rec.updatedBy = row.updated_by;
    rec.noteCount = countNotes(row.body);
    return rec;
  }

  async function pushAll() {
    const ids = (await db.phrases.where('dirty').equals(1).primaryKeys());
    let n = 0;
    for (const id of ids) {
      // A phrase may need two rounds: resend the lost op, then the newer edits.
      for (let round = 0; round < 3; round++) {
        const res = await pushOne(id);
        if (!res) break;
        n++;
        const rec = await db.phrases.get(id);
        if (!rec || !rec.dirty) break;
      }
    }
    return n;
  }

  // ---- pull ----------------------------------------------------------------
  async function pull() {
    let total = 0;
    for (let guard = 0; guard < 1000; guard++) {
      const cursor = await getMeta('cursor', 0);
      const res = await remote.pull(cursor, 200);
      await db.transaction('rw', db.phrases, db.conflicts, db.meta, async () => {
        for (const row of res.phrases) {
          const rec = await db.phrases.get(row.id);
          if (rec && (rec.dirty || rec.pending)) {
            rec.cloudChangedVersion = row.version;             // shown as "changed on another device"
            await db.phrases.put(rec);
            continue;
          }
          if (rec && rec.serverVersion > row.version) continue;
          await db.phrases.put(applyServerRow(rec || { id: row.id, dirty: 0, rev: 0, pending: null, localUpdatedAt: 0 }, row));
        }
        for (const c of res.conflicts) {
          const old = await db.conflicts.get(c.id);
          await db.conflicts.put({
            ...(old || {}),
            id: c.id, phraseId: c.phrase_id, title: c.title, body: c.body, deleted: c.deleted,
            baseVersion: c.base_version, serverVersion: c.server_version, device: c.device,
            resolved: c.resolved || (old && old.retire) ? 1 : 0,
            resolution: c.resolution || (old && old.retire ? 'superseded' : null),
            retire: (old && old.retire && !c.resolved) ? old.retire : null, createdAt: Date.parse(c.created_at) || (old && old.createdAt) || 0,
            pendingResolve: c.resolved ? null : (old && old.pendingResolve) || null,
          });
        }
        await db.meta.put({ key: 'cursor', value: res.cursor });
      });
      total += res.phrases.length + res.conflicts.length;
      if (!res.more) break;
    }
    state.lastPullAt = now();
    return total;
  }

  // ---- conflicts -----------------------------------------------------------
  // keep: 'current' (keep the cloud version) or 'conflict' (adopt the copy)
  async function resolve(conflictId, keep) {
    let job = null;
    await db.transaction('rw', db.conflicts, db.phrases, async () => {
      const c = await db.conflicts.get(conflictId);
      if (!c || c.resolved) return;
      const rec = await db.phrases.get(c.phraseId);
      if (rec && (rec.dirty || rec.pending)) throw new RemoteError('bad', 'このフレーズに未送信の編集があります。先に同期してください');
      if (!c.pendingResolve || c.pendingResolve.keep !== keep) {
        c.pendingResolve = { opId: newId(), keep, base: rec ? rec.serverVersion : 0 };
        await db.conflicts.put(c);
      }
      job = { ...c.pendingResolve, phraseId: c.phraseId };
    });
    if (!job) return null;
    const res = await remote.resolve({
      p_op_id: job.opId, p_conflict_id: conflictId, p_keep: job.keep, p_base_version: job.base, p_device: dev(),
    });
    if (res.status === 'stale') {
      await db.transaction('rw', db.conflicts, async () => {
        const c = await db.conflicts.get(conflictId);
        if (c) { c.pendingResolve = null; await db.conflicts.put(c); }
      });
    }
    await pull();
    log({ t: 'resolve', conflictId, keep, status: res.status });
    emit();
    return res;
  }

  // Settle an older copy of the same edit (keep the cloud version). Marked
  // settled here at once; the cloud is told now or on the next sync.
  async function retireConflict(conflictId) {
    let opId = null;
    await db.transaction('rw', db.conflicts, async () => {
      const c = await db.conflicts.get(conflictId);
      if (!c || (c.resolved && !c.retire)) return;
      c.retire = c.retire || { opId: newId() };
      c.resolved = 1;
      c.resolution = 'superseded';
      await db.conflicts.put(c);
      opId = c.retire.opId;
    });
    if (!opId) return;
    const res = await remote.resolve({
      p_op_id: opId, p_conflict_id: conflictId, p_keep: 'current', p_base_version: 0, p_device: dev(),
    });
    await db.transaction('rw', db.conflicts, async () => {
      const c = await db.conflicts.get(conflictId);
      if (c) { c.retire = null; await db.conflicts.put(c); }
    });
    log({ t: 'retire', conflictId, status: res.status });
  }

  async function resendResolves() {
    const retiring = await db.conflicts.filter((c) => !!c.retire).toArray();
    for (const c of retiring) await retireConflict(c.id);
    const open = await db.conflicts.where('resolved').equals(0).toArray();
    for (const c of open) {
      if (c.pendingResolve) await resolve(c.id, c.pendingResolve.keep);
    }
  }

  // ---- one sync round ------------------------------------------------------
  async function syncNow() {
    if (state.running) { state.again = true; return state.running; }
    state.running = (async () => {
      try {
        do {
          state.again = false;
          await pushAll();
          await resendResolves();
          await pull();
        } while (state.again);
        state.lastError = null;
        state.lastOkAt = now();
        return { ok: true };
      } catch (e) {
        state.lastError = e instanceof RemoteError ? e : new RemoteError('server', String(e && e.message || e));
        log({ t: 'error', kind: state.lastError.kind, detail: state.lastError.detail });
        return { ok: false, error: state.lastError };
      } finally {
        state.running = null;
        emit();
      }
    })();
    return state.running;
  }

  async function summary() {
    const all = await db.phrases.toArray();
    const openConflicts = await db.conflicts.where('resolved').equals(0).toArray();
    return {
      phrases: all.filter((p) => !p.deleted).length,
      deleted: all.filter((p) => p.deleted).length,
      waiting: all.filter((p) => p.dirty || p.pending).length,
      conflicts: openConflicts.length,
      lastError: state.lastError,
      lastOkAt: state.lastOkAt,
      busy: !!state.running,
    };
  }

  return {
    db, create, edit, pushAll, pull, resolve, syncNow, summary, state,
    onChange: (f) => { listeners.add(f); return () => listeners.delete(f); },
  };
}
