// バックアップから戻す（Phase 3設計§5.3、K1）。
// - ファイルを読む（readBackup）：JSONでない・形が違う・新しい形は、何も変えずに理由を返す
// - 件数を数える（planRestore）：ない→そのidで足す／同じ中身→飛ばす／違う中身→新しいidで「（復元）」を付けて足す／
//   新しい版のフレーズ→戻さない／読めない1件→戻さず理由を出す（判断点2）
// - 戻す（applyRestore）：端末のDBへ1回の書き込みでまとめて書く（途中で止まっても半端にならない）。
//   書く直前にもう一度数え直すので、件数を見せた後に同期で変わっていても上書きしない。足したものは送信待ちになる
// - 形式2（Phase 5 B2）：練習の記録はidで重ならないように足す（2回戻しても二重にならない。フレーズが別名で足されても元のidに付けたまま）。
//   設定は applyRestore では書かず、「設定も戻す」を選んだときだけ applySettings で書く（別の端末の設定で今の端末を書きかえないため）
import { PracticeEvent } from '../practice/events';
import { DEFAULT_PRACTICE, normalizePractice, normalizeRange, saveDefaults, saveRange, type SettingsStorage } from '../practice/settings';
import type { ThemeChoice } from '../screens/settings/theme';
import { migrate, schemaOf } from '../storage/migrate';
import type { LocalInternals, Raw } from '../storage/local';
import { SCHEMA, newSyncInfo } from '../storage/types';
import {
  BACKUP_FORMAT,
  type BackupFile,
  type BackupPhrase,
  type BackupReadError,
  type BackupSettings,
  type BrokenEntry,
  type EventsPlan,
  type RestorePlan,
} from './format';

export type ReadResult = { ok: true; file: BackupFile } | { ok: false; error: BackupReadError };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function readBackup(text: string): ReadResult {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return { ok: false, error: { kind: 'not-json' } };
  }
  if (!isObj(v) || !isObj(v.app) || v.app.name !== 'jazz-phrase-lab' || !('format' in v)) return { ok: false, error: { kind: 'not-backup' } };
  const f = v.format;
  if (typeof f !== 'number' || !Number.isInteger(f) || f < 1) return { ok: false, error: { kind: 'broken', message: 'ファイルの形の版が読めません' } };
  if (f > BACKUP_FORMAT) return { ok: false, error: { kind: 'format-too-new', format: f } };
  if (!Array.isArray(v.phrases)) return { ok: false, error: { kind: 'broken', message: 'フレーズの並びがありません' } };
  // 形の版1：そのまま（練習の記録と設定はないだけ）。版を上げたら、ここで古い形を今の形に読み替える（Phase 2設計§3.2と同じ規則）
  if (f === 1) return { ok: true, file: v as unknown as BackupFile };
  // 形の版2：練習の記録は並び（1行ずつの検査は planRestore）。設定は使える値に直し、形が違えば「設定なし」
  if (v.practiceEvents !== undefined && !Array.isArray(v.practiceEvents)) return { ok: false, error: { kind: 'broken', message: '練習の記録の並びがありません' } };
  const { settings, ...rest } = v;
  const s = readSettingsOf(settings);
  return { ok: true, file: { ...(rest as unknown as BackupFile), ...(s && { settings: s }) } };
}

const THEMES: readonly ThemeChoice[] = ['system', 'light', 'dark'];

/** ファイルの設定を使える値に直す（範囲の外は端へ、形の違う項目は既定）。設定の形でなければ undefined */
function readSettingsOf(v: unknown): BackupSettings | undefined {
  if (!isObj(v)) return undefined;
  return {
    practiceDefaults: normalizePractice(v.practiceDefaults, DEFAULT_PRACTICE),
    range: normalizeRange(v.range),
    theme: THEMES.includes(v.theme as ThemeChoice) ? (v.theme as ThemeChoice) : 'system',
  };
}

/**
 * 練習の記録の件数。existing は端末にもうある記録のid。
 * ないidは足す・あるid（ファイルの中で先に出たものも）は飛ばす・形の違う1行は戻さず数える
 */
export function planEvents(file: BackupFile, existing: ReadonlySet<string> = new Set()): EventsPlan {
  const plan: EventsPlan = { add: [], skip: 0, broken: 0 };
  const seen = new Set<string>();
  for (const raw of (file.practiceEvents ?? []) as unknown[]) {
    const r = PracticeEvent.safeParse(raw);
    if (!r.success) {
      plan.broken++;
      continue;
    }
    if (existing.has(r.data.id) || seen.has(r.data.id)) {
      plan.skip++;
      continue;
    }
    seen.add(r.data.id);
    plan.add.push(r.data);
  }
  return plan;
}

/** ファイルの練習の記録のid（端末にあるかを調べるため） */
export function eventIdsOf(file: BackupFile): string[] {
  return [...new Set(((file.practiceEvents ?? []) as unknown[]).flatMap((e) => (isObj(e) && typeof e.id === 'string' ? [e.id] : [])))];
}

export interface SettingsTarget {
  storage?: SettingsStorage;
  /** テーマを覚えて画面に反映する（画面では setThemeChoice） */
  setTheme: (t: ThemeChoice) => void;
}

/** 設定を戻す（「設定も戻す」を選んだときだけ）：既定の練習設定・音域・テーマを書く */
export function applySettings(s: BackupSettings, target: SettingsTarget): void {
  const storage = target.storage ?? (typeof localStorage === 'undefined' ? undefined : localStorage);
  saveDefaults(s.practiceDefaults, storage);
  saveRange(s.range, storage);
  target.setTheme(s.theme);
}

/** 項目の並び順によらない比べ方のための文字列 */
function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (isObj(v)) {
    return `{${Object.keys(v)
      .filter((k) => v[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canon(v[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** 中身が同じか（判断点3）：タイトル・楽譜・メタデータを比べる。ゴミ箱の印・日時は比べない */
export function sameContent(a: Pick<BackupPhrase, 'title' | 'score' | 'meta'>, b: Pick<BackupPhrase, 'title' | 'score' | 'meta'>): boolean {
  return canon({ t: a.title, s: a.score, m: a.meta }) === canon({ t: b.title, s: b.score, m: b.meta });
}

const describe = (v: unknown): Pick<BrokenEntry, 'id' | 'title'> => {
  if (!isObj(v)) return {};
  return { ...(typeof v.id === 'string' ? { id: v.id } : {}), ...(typeof v.title === 'string' ? { title: v.title } : {}) };
};

/**
 * 戻す前の件数。existing は端末のDBの行（id→生の行）。
 * add・skip・rename は今の形（版 SCHEMA）に読み替えたもの（rename はまだ元のidと名前のまま。新しいidは戻すときに付ける）
 */
export function planRestore(file: BackupFile, existing: ReadonlyMap<string, Raw>, existingEvents: ReadonlySet<string> = new Set()): RestorePlan {
  const plan: RestorePlan = { add: [], skip: [], rename: [], tooNew: [], broken: [], events: planEvents(file, existingEvents) };
  // ファイルの中で先に足すと決めたもの（同じidが2つあるとき用）
  const planned = new Map<string, BackupPhrase>();
  for (const entry of file.phrases as unknown[]) {
    if (!isObj(entry) || typeof entry.id !== 'string' || entry.id === '') {
      plan.broken.push({ ...describe(entry), reason: 'フレーズの形をしていません' });
      continue;
    }
    if ((schemaOf(entry) ?? 0) > SCHEMA) {
      plan.tooNew.push(entry as unknown as BackupPhrase);
      continue;
    }
    const m = migrate({ ...entry, sync: newSyncInfo() });
    if (!m.ok) {
      plan.broken.push({ ...describe(entry), reason: m.kind === 'broken' ? m.problems.slice(0, 3).join('／') : '新しい版のデータです' });
      continue;
    }
    const { sync: _sync, ...p } = m.phrase;
    const mine = planned.get(p.id) ?? currentOf(existing.get(p.id));
    if (mine === undefined) {
      plan.add.push(p);
      planned.set(p.id, p);
    } else if (mine !== null && sameContent(mine, p)) plan.skip.push(p);
    else plan.rename.push(p);
  }
  return plan;
}

/** 端末の1件を比べられる形に。ない→undefined、読めない・新しい版→null（比べられないので「違う」＝別名で足す） */
function currentOf(raw: Raw | undefined): BackupPhrase | null | undefined {
  if (raw === undefined) return undefined;
  const m = migrate(raw);
  return m.ok ? m.phrase : null;
}

export interface RestoreDone {
  add: number;
  skip: number;
  rename: number;
  tooNew: number;
  broken: number;
  /** 足した練習の記録（B2） */
  events: number;
  /** 飛ばした練習の記録（もうある） */
  eventsSkip: number;
  /** 戻さなかった練習の記録（読めない1行） */
  eventsBroken: number;
}

export interface RestoreDeps {
  newId?: () => string;
  now?: () => Date;
}

export const RESTORED_SUFFIX = '（復元）';

/** 戻す。端末のDBへの1回の書き込み（トランザクション）。どこかで失敗したら1件も書かない */
export async function applyRestore(target: LocalInternals, file: BackupFile, deps: RestoreDeps = {}): Promise<RestoreDone> {
  const newId = deps.newId ?? (() => crypto.randomUUID());
  const now = (deps.now ?? (() => new Date()))().toISOString();
  const { db, put } = target;
  return db.transaction('rw', [db.phrases, db.heads, db.practice_events], async () => {
    // 件数を見せた後に同期などで変わっていても上書きしないよう、書く直前に数え直す
    const ids = [...new Set((file.phrases as unknown[]).flatMap((e) => (isObj(e) && typeof e.id === 'string' ? [e.id] : [])))];
    const rows = await db.phrases.bulkGet(ids);
    const existing = new Map<string, Raw>();
    rows.forEach((r) => r && existing.set(r.id, r));
    const eventIds = eventIdsOf(file);
    const have = new Set((await db.practice_events.bulkGet(eventIds)).flatMap((e) => (e ? [e.id] : [])));
    const plan = planRestore(file, existing, have);
    for (const p of plan.add) await put({ ...p, sync: newSyncInfo() } as Raw);
    for (const p of plan.rename) {
      let id = newId();
      while (existing.has(id)) id = newId();
      await put({ ...p, id, title: `${p.title}${RESTORED_SUFFIX}`, updatedAt: now, sync: newSyncInfo() } as Raw);
    }
    if (plan.events.add.length > 0) await db.practice_events.bulkAdd(plan.events.add);
    return {
      add: plan.add.length,
      skip: plan.skip.length,
      rename: plan.rename.length,
      tooNew: plan.tooNew.length,
      broken: plan.broken.length,
      events: plan.events.add.length,
      eventsSkip: plan.events.skip,
      eventsBroken: plan.events.broken,
    };
  });
}
