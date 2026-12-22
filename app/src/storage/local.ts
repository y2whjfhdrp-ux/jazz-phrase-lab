// 端末の保存（Phase 2設計§3.4）。IndexedDB（ブラウザーの中のデータベース）を Dexie.js で扱う。
// 版2の表：phrases（1件の全部）・heads（一覧用の要約）・outbox（送信待ち）・conflicts（競合の版）・meta（印など）。
// outbox・conflicts の中身を使うのは同期の部品（F1・G1・G2）。F0では表だけ用意する（波の途中でDBの版を上げないため）。
// IndexedDBは文字をそのまま（文字コードの変換なしで）保存する。ファイルに書き出すとき（MusicXML）は UTF-8 と明示する（POC-04の持ち越し）。
import Dexie, { liveQuery, type Table } from 'dexie';
import { parseScore } from '../core/model/check';
import { progressionOf } from '../core/chord/progression';
import { romanOf } from '../core/chord/roman';
import { PracticeEvent } from '../practice/events';
import { migrate, schemaOf } from './migrate';
import {
  Meta,
  Phrase,
  SCHEMA,
  SyncInfo,
  emptyMeta,
  newSyncInfo,
  type ConflictVersion,
  type Loaded,
  type PhraseHead,
  type PhraseStore,
  type SyncState,
} from './types';

/** 版2の端末のDB（Phase 1のDBとは別の名前。古いDBには手を付けない：F0の決定①） */
export const DEVICE_DB = 'jpl-device';
/** Phase 1のDB。中身を版2に読み替えて写す（元は消さない・書き換えない） */
export const LEGACY_DB = 'jazz-phrase-lab';

/** 読み込んだデータが壊れていたときのエラー（画面で理由を出す） */
export class BrokenPhraseError extends Error {
  constructor(
    readonly id: string,
    readonly problems: string[],
  ) {
    super(`保存データ「${id}」を読めません：${problems.slice(0, 3).join('／')}`);
    this.name = 'BrokenPhraseError';
  }
}

/** 新しい版のアプリで保存されたデータを書き換えようとしたとき（§3.3の①） */
export class ReadOnlyError extends Error {
  constructor(readonly id: string) {
    super('このフレーズは新しい版のアプリで保存されたため、読むだけです（アプリを更新してください）');
    this.name = 'ReadOnlyError';
  }
}

export type Raw = Record<string, unknown> & { id: string };
/** 送信待ち（送りかけ）の1件：送信番号・フレーズのid・もとにした版・送った中身（同じ番号で送り直すため、中身ごと覚える） */
export interface OutboxRow {
  op: string;
  id: string;
  rev: number;
  doc?: Record<string, unknown>;
}
export interface ConflictRow {
  conflictId: string;
  phraseId: string;
  [k: string]: unknown;
}
export interface MetaRow {
  key: string;
  value: unknown;
}

export class DeviceDb extends Dexie {
  phrases!: Table<Raw, string>;
  heads!: Table<PhraseHead, string>;
  outbox!: Table<OutboxRow, string>;
  conflicts!: Table<ConflictRow, string>;
  meta!: Table<MetaRow, string>;
  /** 練習の記録（Phase 5 Q0。端末だけ・同期しない・足すだけ）。書くのはM2 */
  practice_events!: Table<PracticeEvent, string>;
  constructor(name: string) {
    super(name);
    // DBの版（保存データの形の版とは別）。表・索引を足すときは、新しい版を足す（前の版の行は消さない）
    this.version(1).stores({
      phrases: 'id',
      heads: 'id, updatedAt',
      outbox: 'op, id',
      conflicts: 'conflictId, phraseId',
      meta: 'key',
    });
    // 版2（Phase 5 Q0）：練習の記録。今ある表はそのまま。古い版のアプリが開いても、知らない表を無視して読める
    this.version(2).stores({
      practice_events: 'id, phraseId, startedAt',
    });
  }
}

/**
 * 一覧用の要約（heads）の作り方の版。要約に項目を足したら上げる（C2で roman を足して1）。
 * 端末のDBを開いたとき、印がこれと違えば、全部の要約を phrases から1回作り直す（DBの版は上げない）。
 */
export const HEADS_FORMAT = 1;

const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
const syncStateOf = (s: SyncInfo): SyncState => (s.conflict ? 'conflict' : s.dirty ? 'pending' : 'synced');

/** 保存データ1件から一覧用の要約を作る。壊れたもの・新しい版のものも一覧に出せるようにする */
export function headOf(raw: Raw): PhraseHead {
  const m = migrate(raw);
  if (m.ok) {
    const p = m.phrase;
    return { id: p.id, schema: p.schema, title: p.title, meta: p.meta, createdAt: p.createdAt, updatedAt: p.updatedAt, deleted: p.deleted, sync: syncStateOf(p.sync), readOnly: false, roman: romanOf(p.score) };
  }
  const meta = Meta.safeParse(raw.meta);
  const sync = SyncInfo.safeParse(raw.sync);
  return {
    id: raw.id,
    schema: schemaOf(raw) ?? 0,
    title: str(raw.title, '（名前なし）'),
    meta: meta.success ? meta.data : emptyMeta(),
    createdAt: str(raw.createdAt, '1970-01-01T00:00:00.000Z'),
    updatedAt: str(raw.updatedAt, '1970-01-01T00:00:00.000Z'),
    deleted: raw.deleted === true,
    sync: sync.success ? syncStateOf(sync.data) : 'pending',
    readOnly: m.kind === 'newer',
    problem: m.kind === 'broken' ? new BrokenPhraseError(raw.id, m.problems).message : undefined,
  };
}

/** 新しい版のデータを、読める範囲で版2の形にして返す（表示だけに使う。保存はしない） */
function readNewer(raw: Raw): Phrase {
  const score = parseScore(raw.score);
  if (!score.ok) throw new BrokenPhraseError(raw.id, ['新しい版のアプリで保存されたため、この版では楽譜を表示できません（アプリを更新してください）']);
  const h = headOf(raw);
  const sync = SyncInfo.safeParse(raw.sync);
  return { ...raw, schema: h.schema, title: h.title, meta: h.meta, score: score.score, createdAt: h.createdAt, updatedAt: h.updatedAt, deleted: h.deleted, sync: sync.success ? sync.data : newSyncInfo() };
}

/**
 * 競合の版（表 conflicts の行）を、見比べの画面で使う形にする（G2）。片付いたものは除き、古い順。
 * 読めない版（壊れた・新しい版のアプリの版）は見比べられないので除く（コンソールに理由を出す）
 */
export function conflictVersions(rows: ConflictRow[]): ConflictVersion[] {
  const out: ConflictVersion[] = [];
  for (const c of rows) {
    if (c.resolved) continue;
    const doc = (c.doc ?? {}) as Raw;
    const m = migrate({ ...doc, id: c.phraseId, sync: newSyncInfo() });
    if (!m.ok) {
      console.warn('競合の版を読めません', c.conflictId, m);
      continue;
    }
    out.push({
      conflictId: c.conflictId,
      phraseId: c.phraseId,
      baseRev: Number(c.baseRev ?? 0),
      serverRev: Number(c.serverRev ?? 0),
      title: m.phrase.title,
      score: m.phrase.score,
      meta: m.phrase.meta,
      deleted: m.phrase.deleted,
      savedAt: str(c.createdAt, m.phrase.updatedAt),
      device: str(c.device, ''),
    });
  }
  return out.sort((a, b) => a.savedAt.localeCompare(b.savedAt));
}

/** ログインした人ごとの端末のDBの名前（設計§3.4・F1） */
export const userDbName = (userId: string) => `jpl-user-${userId}`;

/**
 * 保存のときの同期の記録（F1）。画面が持っている記録は開いたときのもので古いことがあるので、端末のDBの記録を使う。
 * ただし、開いた後にクラウドから別の版を取り込んでいたら（from＝cloud で版が違う）、画面が見ていた古い版をもとにしたことにする。
 * そうすると送ったときに競合になり、どちらの版も消えない（黙って上書きしない）。
 */
export function mergeSync(mine: SyncInfo, stored: unknown): SyncInfo {
  const db = SyncInfo.safeParse(stored);
  if (!db.success) return { ...mine, dirty: true };
  const s = db.data;
  if (s.rev !== mine.rev && s.from === 'cloud') return { ...s, rev: mine.rev, dirty: true };
  return { ...s, dirty: true };
}

export interface LocalStoreOptions {
  /**
   * 最初に開いたとき、このDBから読み替えて写す（元は書き換えない）。null なら写さない。
   * 並びで渡すと前から順に写す（同じidは先に写したものを残す）。
   * 本人ごとのDBは [DEVICE_DB, LEGACY_DB]：F0の端末のDB（Phase 1の分を含む）と、まだ写していないPhase 1のDB
   */
  legacy?: string | readonly string[] | null;
}

/** 同期の部品（sync/）が端末のDBを直接読み書きするための入口 */
export interface LocalInternals {
  db: DeviceDb;
  /** phrases と heads を一緒に書く（トランザクションの中で呼ぶ） */
  put(raw: Raw): Promise<unknown>;
}

/** 1件から同期の記録を除いた中身（クラウドに送る doc） */
export function docOf(raw: Raw): Record<string, unknown> {
  const { sync: _sync, ...doc } = raw;
  return doc;
}

export function createLocalStore(
  dbName = DEVICE_DB,
  { legacy = LEGACY_DB }: LocalStoreOptions = {},
): PhraseStore & { close(): void; ready: Promise<void>; internals: LocalInternals } {
  const db = new DeviceDb(dbName);

  /** phrases と heads を1回の書き込みで一緒に更新する（ずれない） */
  const put = (raw: Raw) => Promise.all([db.phrases.put(raw), db.heads.put(headOf(raw))]);

  const sources = legacy === null ? [] : typeof legacy === 'string' ? [legacy] : [...legacy];
  const readOld = async (name: string): Promise<Raw[] | null> => {
    if (!(await Dexie.exists(name))) return null;
    // 版を指定せずに開く（今ある形のまま読む）。書き込みはしない
    const old = new Dexie(name);
    await old.open();
    const rows: Raw[] = old.tables.some((t) => t.name === 'phrases') ? await old.table('phrases').toArray() : [];
    old.close();
    return rows;
  };

  /** 要約の作り方が変わっていたら、全部の要約を作り直す（C2。壊れたデータも headOf が理由つきの要約にする） */
  const rebuildHeads = async () => {
    if ((await db.meta.get('headsFormat'))?.value === HEADS_FORMAT) return;
    await db.transaction('rw', [db.phrases, db.heads, db.meta], async () => {
      const rows = await db.phrases.toArray();
      await db.heads.bulkPut(rows.map(headOf));
      await db.meta.put({ key: 'headsFormat', value: HEADS_FORMAT });
    });
  };

  const importLegacy = async () => {
    if (sources.length === 0) return;
    if (await db.meta.get('legacyImported')) return;
    const rows: Raw[] = [];
    const found: string[] = [];
    for (const name of sources) {
      const got = await readOld(name);
      if (got) {
        rows.push(...got);
        found.push(name);
      }
    }
    // 写す元のDBがまだ無ければ、印を付けずに終わる（次に開いたときにもう一度見る）
    if (found.length === 0) return;
    const legacy = found.join(',');
    await db.transaction('rw', [db.phrases, db.heads, db.meta], async () => {
      let count = 0;
      for (const raw of rows) {
        // 途中で止まって2回目になっても、写し済みのものは上書きしない
        if (typeof raw?.id !== 'string' || (await db.phrases.get(raw.id))) continue;
        const m = migrate(raw);
        // 写したものはクラウドにまだ無いので、全部を送信待ち（版0）にする（別の端末のDBで同期済みだったものも）
        // 読めないものもそのまま写す（一覧に理由つきで出し、ゴミ箱に入れられる）
        await put(m.ok ? ({ ...m.phrase, sync: newSyncInfo() } as Raw) : raw);
        count++;
      }
      await db.meta.put({ key: 'legacyImported', value: { from: legacy, at: new Date().toISOString(), count } });
    });
  };

  const ready = (async () => {
    await db.open();
    try {
      await importLegacy();
    } finally {
      // 写すのに失敗しても、要約は作り直す
      await rebuildHeads();
    }
  })();
  // 写す・要約の作り直しに失敗しても、新しいDBは使えるようにする（理由はコンソールに出す）
  const ok = ready.catch((e: unknown) => console.warn('Phase 1のフレーズの写し、または一覧の要約の作り直しができませんでした', e));

  const setDeleted = async (id: string, deleted: boolean) => {
    await ok;
    // Dexieはトランザクションの中で投げたエラーを包み直すので、断るときは印を返して外で投げる
    const refused = await db.transaction('rw', [db.phrases, db.heads], async () => {
      const raw = await db.phrases.get(id);
      if (!raw) return false;
      const m = migrate(raw);
      if (!m.ok && m.kind === 'newer') return true;
      if (m.ok) await put({ ...m.phrase, deleted, sync: { ...m.phrase.sync, dirty: true } } as Raw);
      else await put({ ...raw, deleted });
      return false;
    });
    if (refused) throw new ReadOnlyError(id);
  };

  return {
    ready: ok,
    internals: { db, put },
    async heads() {
      await ok;
      return db.heads.orderBy('updatedAt').reverse().toArray();
    },
    async get(id): Promise<Loaded | undefined> {
      await ok;
      const raw = await db.phrases.get(id);
      if (raw === undefined) return undefined;
      const m = migrate(raw);
      if (m.ok) return { phrase: m.phrase, readOnly: false };
      if (m.kind === 'newer') return { phrase: readNewer(raw), readOnly: true };
      throw new BrokenPhraseError(id, m.problems);
    },
    async save(phrase) {
      await ok;
      // 保存する前にも形と楽譜の約束を確かめる（壊れたデータを書かない）
      const p = Phrase.parse(phrase);
      if (p.schema !== SCHEMA) throw new Error(`版${p.schema}の形では保存できません`);
      const score = parseScore(p.score);
      if (!score.ok) throw new Error(`楽譜の約束を破っています：${score.problems.map((x) => x.message).slice(0, 3).join('／')}`);
      let stored: Phrase = { ...p, meta: { ...p.meta, progression: progressionOf(score.score) }, sync: { ...p.sync, dirty: true } };
      const refused = await db.transaction('rw', [db.phrases, db.heads], async () => {
        const before = await db.phrases.get(p.id);
        if (before && (schemaOf(before) ?? 0) > SCHEMA) return true;
        stored = { ...stored, sync: mergeSync(p.sync, before?.sync) };
        await put(stored as Raw);
        return false;
      });
      if (refused) throw new ReadOnlyError(p.id);
      return stored;
    },
    trash: (id) => setDeleted(id, true),
    restore: (id) => setDeleted(id, false),
    subscribe(id, onChange) {
      // Dexieの liveQuery は、同じタブ・別のタブ（同じDBを開いている）の書き込みの両方で知らせてくれる
      let first = true;
      const sub = liveQuery<unknown>(() => (id === null ? db.heads.toArray() : db.phrases.get(id))).subscribe({
        next: () => {
          if (first) first = false;
          else onChange();
        },
        error: (e: unknown) => console.warn('変更の知らせを受け取れません', e),
      });
      return () => sub.unsubscribe();
    },
    async status() {
      return { kind: 'local' };
    },
    async conflicts(id) {
      await ok;
      return conflictVersions(await db.conflicts.where('phraseId').equals(id).toArray());
    },
    async resolve() {
      // 採用はクラウドで決める（sync/store.ts の withSync が中身を書く）。同期のない保存先では選べない
      throw new Error('ログインしていないので、競合の版を選べません');
    },
    async addPracticeEvent(e) {
      await ok;
      // add は同じidがあると失敗する（直さない・消さない）
      await db.practice_events.add(PracticeEvent.parse(e));
    },
    async practiceEvents(phraseId) {
      await ok;
      return phraseId === undefined
        ? db.practice_events.orderBy('startedAt').toArray()
        : db.practice_events.where('phraseId').equals(phraseId).sortBy('startedAt');
    },
    close() {
      db.close();
    },
  };
}
