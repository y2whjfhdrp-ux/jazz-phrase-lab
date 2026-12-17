// Phase 5 Q0：境目の約束（docs/phase5-design.md §1）。
// フレーズに足す任意の2項目（習熟度・コレクション）、端末のDBの練習の記録の表、12キー・音域の設定の型、
// バックアップの形式2の型、印刷用ページのURL。中身（画面・計算）は波1以降の作業が書く。
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { BACKUP_FORMAT, BACKUP_FORMAT_V2, type BackupFile } from '../../src/backup/format';
import { hrefOf, parseRoute } from '../../src/library/route';
import { PracticeEvent } from '../../src/practice/events';
import {
  DEFAULT_PRACTICE,
  DEFAULT_RANGE,
  DEFAULT_TWELVE,
  RANGE_KEY,
  loadRange,
  normalizePractice,
  normalizeRange,
  normalizeTwelve,
  octaveModeOf,
  saveRange,
  twelveOf,
} from '../../src/practice/settings';
import { DeviceDb, createLocalStore } from '../../src/storage/local';
import { Meta, PITCH_CLASSES, Phrase, SCHEMA, emptyMeta } from '../../src/storage/types';
import { phrase } from './storage/helpers';

class MemoryStorage {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
}

let n = 0;
const closers: { close(): void }[] = [];
afterEach(() => closers.splice(0).forEach((s) => s.close()));
const dbName = () => `q0-${++n}`;

describe('フレーズの任意の2項目（設計§1.1）', () => {
  it('保存データの版は2のまま。2項目がないフレーズも今までどおり読める', () => {
    expect(SCHEMA).toBe(2);
    expect(Meta.safeParse(emptyMeta()).success).toBe(true);
    expect(emptyMeta()).not.toHaveProperty('mastery');
    expect(emptyMeta()).not.toHaveProperty('collections');
  });

  it('習熟度：キーは主音のピッチクラス0〜11（Cが0）、値は learning／mastered。書いていないキーは未習得', () => {
    expect(PITCH_CLASSES).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    const ok = Meta.safeParse({ ...emptyMeta(), mastery: { '0': 'mastered', '7': 'learning', '11': 'learning' } });
    expect(ok.success).toBe(true);
    for (const bad of [{ '12': 'learning' }, { '-1': 'learning' }, { C: 'learning' }, { '01': 'learning' }, { '3': 'done' }, { '3': 1 }]) {
      expect(Meta.safeParse({ ...emptyMeta(), mastery: bad }).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it('コレクション：名前（空でない）と並び順（小数も可）。同じフレーズが複数のコレクションに入れる', () => {
    const ok = Meta.safeParse({ ...emptyMeta(), collections: [{ name: 'バップの定番', order: 1.5 }, { name: 'II-V', order: 0 }] });
    expect(ok.success).toBe(true);
    expect(Meta.safeParse({ ...emptyMeta(), collections: [{ name: '', order: 1 }] }).success).toBe(false);
    expect(Meta.safeParse({ ...emptyMeta(), collections: [{ name: 'a', order: Number.NaN }] }).success).toBe(false);
    expect(Meta.safeParse({ ...emptyMeta(), collections: [{ name: 'a' }] }).success).toBe(false);
    // 後の版が足した項目は落とさずに持ち運ぶ
    const later = Meta.parse({ ...emptyMeta(), collections: [{ name: 'a', order: 1, color: 'red' }] });
    expect(later.collections?.[0]).toEqual({ name: 'a', order: 1, color: 'red' });
  });

  it('端末に保存して読むと2項目がそのまま戻り、一覧用の要約（heads）にも入る', async () => {
    const store = createLocalStore(dbName(), { legacy: null });
    closers.push(store);
    const p: Phrase = {
      ...phrase('a', '2026-12-10T01:00:00.000Z'),
      meta: { ...emptyMeta(), mastery: { '0': 'mastered', '3': 'learning' }, collections: [{ name: 'バップの定番', order: 2 }] },
    };
    await store.save(p);
    const got = (await store.get('a'))?.phrase;
    expect(got?.meta.mastery).toEqual({ '0': 'mastered', '3': 'learning' });
    expect(got?.meta.collections).toEqual([{ name: 'バップの定番', order: 2 }]);
    const head = (await store.heads())[0];
    expect(head?.meta.mastery).toEqual({ '0': 'mastered', '3': 'learning' });
    expect(head?.meta.collections).toEqual([{ name: 'バップの定番', order: 2 }]);
  });
});

describe('練習の記録の表（設計§1.2、端末だけ）', () => {
  const ev: PracticeEvent = {
    id: 'e1',
    phraseId: 'a',
    startedAt: '2026-12-10T01:00:00.000Z',
    seconds: 42.5,
    kind: 'twelve',
    key: 5,
    bpm: 160,
    plays: 2,
    completed: true,
    device: 'iPad',
  };

  it('1行の形：種類は play／twelve、キーは0〜11、長さ・回数は0以上', () => {
    expect(PracticeEvent.safeParse(ev).success).toBe(true);
    expect(PracticeEvent.safeParse({ ...ev, kind: 'loop' }).success).toBe(false);
    expect(PracticeEvent.safeParse({ ...ev, key: 12 }).success).toBe(false);
    expect(PracticeEvent.safeParse({ ...ev, seconds: -1 }).success).toBe(false);
    expect(PracticeEvent.safeParse({ ...ev, plays: 1.5 }).success).toBe(false);
  });

  it('端末のDBの版2に表 practice_events がある（フレーズのid・始めた日時で引ける）', async () => {
    const db = new DeviceDb(dbName());
    closers.push(db);
    await db.open();
    expect(db.verno).toBe(2);
    await db.practice_events.add(ev);
    await db.practice_events.add({ ...ev, id: 'e2', phraseId: 'b', startedAt: '2026-12-10T02:00:00.000Z' });
    expect(await db.practice_events.where('phraseId').equals('a').toArray()).toEqual([ev]);
    expect((await db.practice_events.orderBy('startedAt').reverse().first())?.id).toBe('e2');
  });

  it('版1の端末のDBを開くと版2に上がり、フレーズ・同期の記録はそのまま残る', async () => {
    const name = dbName();
    const old = new Dexie(name);
    old.version(1).stores({ phrases: 'id', heads: 'id, updatedAt', outbox: 'op, id', conflicts: 'conflictId, phraseId', meta: 'key' });
    await old.open();
    await old.table('phrases').put({ ...phrase('a', '2026-12-10T01:00:00.000Z') });
    await old.table('outbox').put({ op: 'op1', id: 'a', rev: 0 });
    await old.table('meta').put({ key: 'legacyImported', value: { count: 1 } });
    old.close();

    const store = createLocalStore(name, { legacy: null });
    closers.push(store);
    await store.ready;
    expect(store.internals.db.verno).toBe(2);
    expect((await store.get('a'))?.phrase.title).toBe('フレーズ a');
    expect(await store.internals.db.outbox.count()).toBe(1);
    expect(await store.internals.db.meta.get('legacyImported')).toBeTruthy();
    expect(await store.internals.db.practice_events.count()).toBe(0);
  });

  it('版2になったDBを、まだ版1の古いアプリ（別のタブ・キャッシュ）が開いてもフレーズを読める', async () => {
    const name = dbName();
    const store = createLocalStore(name, { legacy: null });
    await store.save(phrase('a', '2026-12-10T01:00:00.000Z'));
    store.close();
    const old = new Dexie(name);
    old.version(1).stores({ phrases: 'id', heads: 'id, updatedAt', outbox: 'op, id', conflicts: 'conflictId, phraseId', meta: 'key' });
    await old.open();
    expect(await old.table('phrases').count()).toBe(1);
    old.close();
  });
});

describe('12キー練習・オクターブの自動・音域の設定（設計§1.2）', () => {
  it('12キーの既定：オフ・4度圏・開始は基準キー・任意の順は半音上がる順・各キー2回・カウントインは最初だけ・終わったら止める', () => {
    expect(DEFAULT_TWELVE).toEqual({
      enabled: false,
      order: 'fourths',
      start: null,
      custom: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
      repeat: 2,
      countInEvery: 'first',
      atEnd: 'stop',
    });
  });

  it('今までの設定（12キー・オクターブの自動がない）はそのまま読め、既定で補える', () => {
    const s = normalizePractice({ bpm: 90 }, DEFAULT_PRACTICE);
    expect(s).not.toHaveProperty('twelve');
    expect(s.transpose).not.toHaveProperty('octaveMode');
    expect(twelveOf(s)).toEqual(DEFAULT_TWELVE);
    expect(twelveOf(s)).not.toBe(DEFAULT_TWELVE);
    expect(octaveModeOf(s.transpose)).toBe('manual');
  });

  it('覚えた12キー・オクターブの自動は、読み直しても同じ', () => {
    const twelve = { ...DEFAULT_TWELVE, enabled: true, order: 'custom' as const, start: 3, custom: [11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0], repeat: 4, countInEvery: 'repeat' as const, atEnd: 'loop' as const };
    const s = normalizePractice({ ...DEFAULT_PRACTICE, twelve, transpose: { ...DEFAULT_PRACTICE.transpose, octaveMode: 'auto' } }, DEFAULT_PRACTICE);
    expect(twelveOf(s)).toEqual(twelve);
    expect(octaveModeOf(s.transpose)).toBe('auto');
  });

  it('壊れた12キーの値は項目ごとに既定へ戻す（反復は1〜8の端に寄せる、任意の順は0〜11をちょうど1回ずつ）', () => {
    const t = normalizeTwelve({ enabled: 'yes', order: 'thirds', start: 12, custom: [0, 1, 2], repeat: 'x', countInEvery: 'bar', atEnd: 'again' });
    expect(t).toEqual(DEFAULT_TWELVE);
    expect(normalizeTwelve({ repeat: 0 }).repeat).toBe(1);
    expect(normalizeTwelve({ repeat: 20 }).repeat).toBe(8);
    expect(normalizeTwelve({ repeat: 3.4 }).repeat).toBe(3);
    expect(normalizeTwelve({ custom: [0, 0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] }).custom).toEqual(DEFAULT_TWELVE.custom);
    for (const order of ['up', 'down', 'fourths', 'fifths', 'random', 'custom'] as const) expect(normalizeTwelve({ order }).order).toBe(order);
    expect(normalizeTwelve(null)).toEqual(DEFAULT_TWELVE);
    expect(octaveModeOf({ key: null, semitones: 0, octave: 0, octaveMode: 'x' as never })).toBe('manual');
  });

  it('音域の既定は E2〜B♭4（実音、MIDIの番号で40〜70）。端末に覚える', () => {
    expect(DEFAULT_RANGE).toEqual({ low: 40, high: 70 });
    const mem = new MemoryStorage();
    expect(loadRange(mem)).toEqual(DEFAULT_RANGE);
    saveRange({ low: 36, high: 72 }, mem);
    expect(JSON.parse(mem.getItem(RANGE_KEY)!)).toEqual({ low: 36, high: 72 });
    expect(loadRange(mem)).toEqual({ low: 36, high: 72 });
    mem.setItem(RANGE_KEY, '{壊れた');
    expect(loadRange(mem)).toEqual(DEFAULT_RANGE);
  });

  it('音域の値の手直し：逆なら入れ替え、ピアノの鍵盤（21〜108）の外は端へ、同じ音・形違いは既定へ', () => {
    expect(normalizeRange({ low: 70, high: 40 })).toEqual({ low: 40, high: 70 });
    expect(normalizeRange({ low: 0, high: 200 })).toEqual({ low: 21, high: 108 });
    expect(normalizeRange({ low: 50, high: 50 })).toEqual(DEFAULT_RANGE);
    expect(normalizeRange({ low: '40', high: 70 })).toEqual(DEFAULT_RANGE);
    expect(normalizeRange(undefined)).toEqual(DEFAULT_RANGE);
  });
});

describe('バックアップの形式2の型（設計§1.3・§7）', () => {
  it('形式2の番号と型（Q0で決め、B2で書き出す形式を2に上げた）', () => {
    expect(BACKUP_FORMAT).toBe(BACKUP_FORMAT_V2);
    expect(BACKUP_FORMAT_V2).toBe(2);
    const f: BackupFile = {
      format: BACKUP_FORMAT_V2,
      app: { name: 'jazz-phrase-lab', version: '0', commit: 'x' },
      exportedAt: '2026-12-10T01:00:00.000Z',
      count: 0,
      phrases: [],
      settings: { practiceDefaults: DEFAULT_PRACTICE, range: DEFAULT_RANGE, theme: 'system' },
      practiceEvents: [],
    };
    expect(f.settings?.range).toEqual({ low: 40, high: 70 });
  });
});

describe('印刷用ページのURL（設計§6.1）', () => {
  it('#/print?ids=a,b で選んだフレーズを並べる。戻すと同じURL', () => {
    expect(parseRoute('#/print?ids=a,b')).toEqual({ name: 'print', ids: ['a', 'b'], opts: {} });
    const r = { name: 'print' as const, ids: ['a b', 'c,d'], opts: { transpose: '1' } };
    expect(parseRoute(hrefOf(r))).toEqual(r);
  });
  it('idのないとき・空のidは空の並び。今までのURLは変わらない', () => {
    expect(parseRoute('#/print')).toEqual({ name: 'print', ids: [], opts: {} });
    expect(parseRoute('#/print?ids=,a,')).toEqual({ name: 'print', ids: ['a'], opts: {} });
    expect(parseRoute('#/settings')).toEqual({ name: 'settings' });
    expect(parseRoute('#/phrase/p1/practice')).toEqual({ name: 'practice', id: 'p1' });
    expect(parseRoute('#/printx')).toEqual({ name: 'library' });
  });
});
