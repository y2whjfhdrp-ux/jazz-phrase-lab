// バックアップのファイルの約束（Phase 3設計§5、最小版）。約束はH0、中身（書き出し・読み込み・戻す規則・画面）はK1。
// - 中身は全フレーズ（ゴミ箱も）を保存データの形（版2）のまま。同期の記録・ログインの情報・端末の設定・競合の版は入れない
// - 戻すとき、同じidで中身が違えば上書きせず「元の名前（復元）」の別のフレーズとして足す（判断点4）
// - 形を変えたら BACKUP_FORMAT を上げ、古い形のファイルも読めるようにする（Phase 2設計§3.2と同じ規則）
// Phase 5 Q0：形式2（設定・練習の記録を足す）の型を先に決め、B2で書き出す形式を2に上げた。形式1のファイルも今までどおり戻せる。
import type { PracticeEvent } from '../practice/events';
import type { PracticeSettings, RangeSetting } from '../practice/settings';
import type { ThemeChoice } from '../screens/settings/theme';
import type { Phrase } from '../storage/types';

/** 形式2（Phase 5 B2）：settings と practiceEvents を足す。習熟度・コレクションはフレーズの中なので何もしなくても入る */
export const BACKUP_FORMAT_V2 = 2;
/** ファイルの形の版（書き出す形式。B2で2に上げた。これより大きいファイルは「アプリを更新してから」） */
export const BACKUP_FORMAT = BACKUP_FORMAT_V2;

/** 形式2で入れる端末の設定（ログインの情報・端末の名前は入れない：要件§8.3）。戻すのは「設定も戻す」を選んだときだけ */
export interface BackupSettings {
  /** 既定の練習設定（BPM・Swing・メトロノーム・カウントイン） */
  practiceDefaults: PracticeSettings;
  range: RangeSetting;
  theme: ThemeChoice;
}

/**
 * ファイルに入れる1件：保存データから同期の記録（sync）を除いたもの。
 * Phrase は知らない項目も持てる形（looseObject）なので、Omit だと id・title などの名前が消える。名前を残して sync だけ除く
 */
export type BackupPhrase = { [K in keyof Phrase as K extends 'sync' ? never : K]: Phrase[K] };

export interface BackupFile {
  /** ファイルの形の版（BACKUP_FORMAT） */
  format: number;
  app: { name: 'jazz-phrase-lab'; version: string; commit: string };
  /** 書き出した日時（ISO 8601） */
  exportedAt: string;
  /** フレーズの件数（ゴミ箱を含む） */
  count: number;
  phrases: BackupPhrase[];
  /** 形式2から（B2） */
  settings?: BackupSettings;
  /** 形式2から（B2）：練習の記録 */
  practiceEvents?: PracticeEvent[];
}

/** ファイルの中の1件が読めない（K1の判断点2：その1件だけ戻さず、件数に出す） */
export interface BrokenEntry {
  /** 読めたときだけ */
  id?: string;
  title?: string;
  reason: string;
}

/** 戻す前に見せる件数（足す・飛ばす・別名で足す・新しい形なので戻さない・読めない） */
export interface RestorePlan {
  add: BackupPhrase[];
  skip: BackupPhrase[];
  /** 同じidで中身が違う：新しいidと「（復元）」付きの名前で足す */
  rename: BackupPhrase[];
  /** このアプリより新しい形のデータ：戻さず「アプリを更新してから」と出す */
  tooNew: BackupPhrase[];
  /** 読めない1件（K1で足した）：戻さず、件数と理由を出す */
  broken: BrokenEntry[];
  /** 練習の記録（B2）：ないidは足す・あるidは飛ばす・読めない1行は戻さず数える。形式1のファイルは全部0 */
  events: EventsPlan;
}

/** 練習の記録の件数（B2）。フレーズが別名で足されても、記録は元のidのフレーズに付けたまま */
export interface EventsPlan {
  add: PracticeEvent[];
  skip: number;
  broken: number;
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
