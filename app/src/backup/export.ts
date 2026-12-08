// バックアップの書き出し（Phase 3設計§5.2、K1）。
// - 端末のDBにある全フレーズ（ゴミ箱の中も、読めないものも）を、保存データの形のまま入れる
// - 同期の記録（sync）は入れない。競合の版・送信待ちの記録・ログインの情報・端末の設定も入れない
// - 「最後に書き出した日」はこの端末のDB（meta）に覚える（同期しない：判断点4）
import { docOf, type DeviceDb } from '../storage/local';
import { BACKUP_FORMAT, type BackupFile, type BackupPhrase } from './format';

/** meta の鍵：最後に書き出した日時（ISO 8601） */
export const LAST_BACKUP_KEY = 'lastBackupAt';

export interface BackupApp {
  version: string;
  commit: string;
}

/** 書き出す中身を作る。conflicts＝片付いていない競合の版の数（ファイルには入らないので、画面で知らせる） */
export async function buildBackup(db: DeviceDb, app: BackupApp, now: Date): Promise<{ file: BackupFile; conflicts: number }> {
  const [rows, open] = await db.transaction('r', [db.phrases, db.conflicts], () =>
    Promise.all([db.phrases.toArray(), db.conflicts.filter((c) => !c.resolved).count()]),
  );
  // 新しい順（ファイルを目で見たときに分かりやすく）。並びは戻すときの結果には関係しない
  const phrases = rows
    .map((r) => docOf(r) as BackupPhrase)
    .sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));
  return {
    file: {
      format: BACKUP_FORMAT,
      app: { name: 'jazz-phrase-lab', version: app.version, commit: app.commit },
      exportedAt: now.toISOString(),
      count: phrases.length,
      phrases,
    },
    conflicts: open,
  };
}

/** ファイルの中身（JSON）。5,000件でも小さく速いように、字下げはしない */
export function backupText(file: BackupFile): string {
  return JSON.stringify(file);
}

export async function markBackedUp(db: DeviceDb, at: Date): Promise<void> {
  await db.meta.put({ key: LAST_BACKUP_KEY, value: at.toISOString() });
}

export async function lastBackupAt(db: DeviceDb): Promise<string | null> {
  const v = (await db.meta.get(LAST_BACKUP_KEY))?.value;
  return typeof v === 'string' ? v : null;
}
