// クラウド（Supabase）との約束（Phase 2 F1）。同期の部品は Remote だけを使い、相手が本物か偽物かを知らない。
// 本物は supabase-js の rpc（データベースの関数を呼ぶ仕組み）で app/supabase/schema.sql の関数を呼ぶ。
// 送れない理由の分け方は POC-10（休止中・再開の途中・ログイン切れなど）。
import type { SupabaseClient } from '@supabase/supabase-js';
import type { SyncReason } from '../storage/types';

/** クラウドに保存されている1件（取り込み・1件読みの答え） */
export interface CloudPhrase {
  id: string;
  schema: number;
  title: string;
  doc: Record<string, unknown>;
  deleted: boolean;
  rev: number;
  change_seq: number;
  updated_at: string;
  updated_by: string | null;
}

/** クラウドに保存されている競合の版 */
export interface CloudConflict {
  id: string;
  phrase_id: string;
  base_rev: number;
  server_rev: number;
  schema: number;
  title: string;
  doc: Record<string, unknown>;
  deleted: boolean;
  device: string | null;
  created_at: string;
  resolved: boolean;
  resolution: string | null;
  change_seq: number;
}

export type PushResult =
  | { status: 'applied'; rev: number; seq: number; replay?: boolean }
  | { status: 'conflict'; conflict_id: string; rev: number; seq: number; replay?: boolean }
  | { status: 'outdated'; schema: number };

export interface PullResult {
  phrases: CloudPhrase[];
  conflicts: CloudConflict[];
  cursor: number;
  more: boolean;
}

export interface PushArgs {
  op: string;
  id: string;
  baseRev: number;
  doc: Record<string, unknown>;
  device: string;
}

export interface Remote {
  push(a: PushArgs): Promise<PushResult>;
  pull(after: number, limit: number, selftest?: boolean): Promise<PullResult>;
  get(id: string): Promise<CloudPhrase | null>;
  resolve(a: { op: string; conflictId: string; keep: 'current' | 'conflict'; baseRev: number; device: string }): Promise<Record<string, unknown>>;
  whoami(): Promise<{ user: string; allowed: boolean }>;
  selftestCleanup(): Promise<{ phrases: number; conflicts: number }>;
}

/** 送れなかった理由つきのエラー */
export class RemoteError extends Error {
  constructor(
    readonly reason: SyncReason | 'bad' | 'server',
    readonly detail: string,
    readonly status = 0,
    readonly code = '',
  ) {
    super(`${reason}: ${detail}`);
    this.name = 'RemoteError';
  }
}

const PAUSED_STATUS = new Set([540, 502, 503, 520, 521, 522, 523, 530]);

/** エラーを理由に分ける（POC-10の classify と同じ考え方。休止中はHTTPの番号ではなく接続失敗になることが多い） */
export function classify(error: unknown, status: number): RemoteError {
  const e = (error ?? {}) as { message?: string; details?: string; hint?: string; code?: string };
  const msg = String(e.message || e.details || e.hint || error || '');
  const code = String(e.code ?? '');
  const online = typeof navigator === 'undefined' || navigator.onLine !== false;
  if (!status && /Failed to fetch|Load failed|NetworkError|network|fetch/i.test(msg)) return new RemoteError(online ? 'unreachable' : 'offline', msg, status, code);
  // 休止から再開した直後は、APIは動いているがこちらの関数をまだ読み込んでいない
  if (code === 'PGRST202' || code === 'PGRST205' || code === 'PGRST002' || (status === 404 && /schema cache/i.test(msg))) return new RemoteError('resuming', msg, status, code);
  if (PAUSED_STATUS.has(status)) return new RemoteError('paused', msg || `HTTP ${status}`, status, code);
  if (status === 401 || code === 'PGRST301' || code === 'PGRST303' || /JWT|token/i.test(msg)) return new RemoteError('signed-out', msg, status, code);
  if (code === '42501' || status === 403) return new RemoteError('not-allowed', msg, status, code);
  if (code === '22023' || status === 400) return new RemoteError('bad', msg, status, code);
  if (!status) return new RemoteError(online ? 'unreachable' : 'offline', msg || '返事がありません', status, code);
  return new RemoteError('server', msg || `HTTP ${status}`, status, code);
}

/** 本物のクラウド（supabase-js） */
export function supabaseRemote(sb: SupabaseClient): Remote {
  async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    let r;
    try {
      r = await sb.rpc(fn, args);
    } catch (e) {
      throw classify(e, 0);
    }
    if (r.error) throw classify(r.error, r.status);
    return r.data as T;
  }
  return {
    push: (a) => rpc('jpl_push', { p_op_id: a.op, p_id: a.id, p_base_rev: a.baseRev, p_doc: a.doc, p_device: a.device }),
    pull: (after, limit, selftest = false) => rpc('jpl_pull', { p_after: after, p_limit: limit, p_selftest: selftest }),
    get: (id) => rpc('jpl_get', { p_id: id }),
    resolve: (a) => rpc('jpl_resolve', { p_op_id: a.op, p_conflict_id: a.conflictId, p_keep: a.keep, p_base_rev: a.baseRev, p_device: a.device }),
    whoami: () => rpc('jpl_whoami', {}),
    selftestCleanup: () => rpc('jpl_selftest_cleanup', {}),
  };
}

/** 理由の短い言葉（上のバー・一覧に出す） */
export const REASON_TEXT: Record<SyncReason, string> = {
  offline: 'オフライン',
  unreachable: 'クラウドに届かない（休止の可能性）',
  paused: 'クラウドが休止中',
  resuming: '再開の途中',
  'signed-out': 'ログインしていません',
  'not-allowed': '許可されていないアカウント',
  outdated: 'アプリの更新が必要',
};
