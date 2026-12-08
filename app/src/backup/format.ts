// バックアップのファイルの約束（Phase 3設計§5、最小版）。約束はH0、中身（書き出し・読み込み・戻す規則・画面）はK1。
// - 中身は全フレーズ（ゴミ箱も）を保存データの形（版2）のまま。同期の記録・ログインの情報・端末の設定・競合の版は入れない
// - 戻すとき、同じidで中身が違えば上書きせず「元の名前（復元）」の別のフレーズとして足す（判断点4）
// - 形を変えたら BACKUP_FORMAT を上げ、古い形のファイルも読めるようにする（Phase 2設計§3.2と同じ規則）
import type { Phrase } from '../storage/types';

/** ファイルの形の版 */
export const BACKUP_FORMAT = 1;

/** ファイルに入れる1件：保存データから同期の記録（sync）を除いたもの */
export type BackupPhrase = Omit<Phrase, 'sync'>;

export interface BackupFile {
  /** ファイルの形の版（BACKUP_FORMAT） */
  format: number;
  app: { name: 'jazz-phrase-lab'; version: string; commit: string };
  /** 書き出した日時（ISO 8601） */
  exportedAt: string;
  /** フレーズの件数（ゴミ箱を含む） */
  count: number;
  phrases: BackupPhrase[];
}

/** 戻す前に見せる件数（足す・飛ばす・別名で足す・新しい形なので戻さない） */
export interface RestorePlan {
  add: BackupPhrase[];
  skip: BackupPhrase[];
  /** 同じidで中身が違う：新しいidと「（復元）」付きの名前で足す */
  rename: BackupPhrase[];
  /** このアプリより新しい形のデータ：戻さず「アプリを更新してから」と出す */
  tooNew: BackupPhrase[];
}

/** 読めなかった理由（何も変えずに出す。AT-18と同じ考え方） */
export type BackupReadError =
  | { kind: 'not-json' }
  | { kind: 'not-backup' }
  /** ファイルの形の版が、このアプリより新しい */
  | { kind: 'format-too-new'; format: number }
  | { kind: 'broken'; message: string };

const pad = (n: number) => String(n).padStart(2, '0');

/** jpl-backup-YYYYMMDD-HHMM.json（日本時間。英数字だけ：POC-14の「日本語のダウンロード名が無視される」対策） */
export function backupFileName(at: Date): string {
  const j = new Date(at.getTime() + 9 * 3600_000);
  const d = `${j.getUTCFullYear()}${pad(j.getUTCMonth() + 1)}${pad(j.getUTCDate())}`;
  return `jpl-backup-${d}-${pad(j.getUTCHours())}${pad(j.getUTCMinutes())}.json`;
}
