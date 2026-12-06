// 偽のクラウド（メモリーの中だけ）。app/supabase/schema.sql の関数と同じ約束で答える。
// 本物のSQLそのものは test/sql/run-sql.mjs（手元のPostgreSQL）と画面の自動確認で確かめる。ここは同期の部品の単体テスト用。
import type { CloudConflict, CloudPhrase, PushResult, Remote } from '../../../src/sync/remote';
import { RemoteError } from '../../../src/sync/remote';

export function fakeCloud() {
  let seq = 0;
  const phrases = new Map<string, CloudPhrase>();
  const conflicts = new Map<string, CloudConflict>();
  const ops = new Map<string, Record<string, unknown>>();
  const now = () => new Date().toISOString();
  const cloud = {
    phrases,
    conflicts,
    calls: 0,
    /** 競合の版を片付けた回数 */
    resolves: 0,
    /** true の間は通信できない（オフライン） */
    offline: false,
    /** 次の送信は、クラウドで保存してから返事をなくす（返事が届かない） */
    loseNextAnswer: false,
    remote(): Remote {
      const gate = () => {
        cloud.calls++;
        if (cloud.offline) throw new RemoteError('offline', 'Failed to fetch');
      };
      return {
        async push(a) {
          gate();
          const prev = ops.get(a.op);
          if (prev) return { ...prev, replay: true } as PushResult;
          const cur = phrases.get(a.id);
          const schema = Number(a.doc.schema);
          if (cur && schema < cur.schema) return { status: 'outdated', schema: cur.schema };
          seq++;
          let res: PushResult;
          const row = (rev: number): CloudPhrase => ({ id: a.id, schema, title: String(a.doc.title ?? ''), doc: structuredClone(a.doc), deleted: a.doc.deleted === true, rev, change_seq: seq, updated_at: now(), updated_by: a.device });
          if (!cur && a.baseRev === 0) {
            phrases.set(a.id, row(1));
            res = { status: 'applied', rev: 1, seq };
          } else if (cur && cur.rev === a.baseRev) {
            phrases.set(a.id, row(cur.rev + 1));
            res = { status: 'applied', rev: cur.rev + 1, seq };
          } else {
            conflicts.set(a.op, { id: a.op, phrase_id: a.id, base_rev: a.baseRev, server_rev: cur?.rev ?? 0, schema, title: String(a.doc.title ?? ''), doc: structuredClone(a.doc), deleted: false, device: a.device, created_at: now(), resolved: false, resolution: null, change_seq: seq });
            res = { status: 'conflict', conflict_id: a.op, rev: cur?.rev ?? 0, seq };
          }
          ops.set(a.op, res);
          if (cloud.loseNextAnswer) {
            cloud.loseNextAnswer = false;
            throw new RemoteError('unreachable', 'Failed to fetch');
          }
          return res;
        },
        async pull(after, limit) {
          gate();
          const all = [
            ...[...phrases.values()].map((p) => ({ k: 'p' as const, s: p.change_seq, p })),
            ...[...conflicts.values()].map((c) => ({ k: 'c' as const, s: c.change_seq, c })),
          ]
            .filter((x) => x.s > after)
            .sort((a, b) => a.s - b.s)
            .slice(0, limit);
          return {
            phrases: all.flatMap((x) => (x.k === 'p' ? [structuredClone(x.p)] : [])),
            conflicts: all.flatMap((x) => (x.k === 'c' ? [structuredClone(x.c)] : [])),
            cursor: all.length ? all[all.length - 1]!.s : after,
            more: all.length >= limit,
          };
        },
        async get(id) {
          gate();
          const p = phrases.get(id);
          return p ? structuredClone(p) : null;
        },
        async resolve(a) {
          // app/supabase/schema.sql の jpl_resolve と同じ決まり（G1：今の版を残す、G2：競合の版を残す）
          gate();
          const prev = ops.get(a.op);
          if (prev) return { ...prev, replay: true };
          const c = conflicts.get(a.conflictId);
          if (!c) throw new RemoteError('server', 'not found');
          if (c.resolved) {
            const res = { status: 'already', resolution: c.resolution };
            ops.set(a.op, res as never);
            return res;
          }
          const cur = phrases.get(c.phrase_id);
          if (a.keep === 'conflict') {
            if ((cur?.rev ?? 0) !== a.baseRev) return { status: 'stale', rev: cur?.rev ?? 0 };
            if (cur && c.schema < cur.schema) return { status: 'outdated', schema: cur.schema };
            seq++;
            phrases.set(c.phrase_id, { id: c.phrase_id, schema: c.schema, title: c.title, doc: structuredClone(c.doc), deleted: c.deleted, rev: (cur?.rev ?? 0) + 1, change_seq: seq, updated_at: now(), updated_by: a.device });
          }
          seq++;
          conflicts.set(a.conflictId, { ...c, resolved: true, resolution: a.keep, change_seq: seq });
          const res = { status: 'resolved', resolution: a.keep, rev: a.keep === 'conflict' ? (cur?.rev ?? 0) + 1 : (cur?.rev ?? 0), seq };
          ops.set(a.op, res as never);
          cloud.resolves++;
          return res;
        },
        async whoami() {
          gate();
          return { user: 'me', allowed: true };
        },
        async selftestCleanup() {
          return { phrases: 0, conflicts: 0 };
        },
      };
    },
  };
  return cloud;
}
