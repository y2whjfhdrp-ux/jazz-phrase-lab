// Phase 3 K1 バックアップ・復元（最小版、設計§5）：書き出し・読み込み・戻す規則・まとめて書く
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { buildBackup, backupText, lastBackupAt, markBackedUp } from '../../../src/backup/export';
import { applyRestore, planRestore, readBackup, sameContent } from '../../../src/backup/restore';
import { BACKUP_FORMAT, type BackupFile } from '../../../src/backup/format';
import { createLocalStore, type Raw } from '../../../src/storage/local';
import { SCHEMA } from '../../../src/storage/types';
import { emptyScore, loadFixture } from '../core/fixtures';
import type { Score } from '../../../src/core/model/score';
import { phrase } from '../storage/helpers';

let n = 0;
const fresh = () => createLocalStore(`k1-${n++}`, { legacy: null });
const APP = { version: '0.0.1', commit: 'abc1234' };
const NOW = new Date('2026-12-09T00:00:00.000Z');
const ids = () => {
  let i = 0;
  return () => `new-${++i}`;
};

/** 中身の違う楽譜（譜例X01） */
const other = (): Score => loadFixture('X01') as Score;

async function seeded() {
  const s = fresh();
  await s.save(phrase('a', '2026-12-08T01:00:00.000Z'));
  await s.save({ ...phrase('b', '2026-12-08T02:00:00.000Z', other()), meta: { ...phrase('b', '').meta, tags: ['ii-V'], performer: 'J.J. Johnson' } });
  await s.save(phrase('c', '2026-12-08T03:00:00.000Z'));
  await s.trash('c');
  return s;
}

describe('書き出し（設計§5.2）', () => {
  it('ゴミ箱を含む全フレーズを、同期の記録を除いて入れる。先頭に形の版・アプリの版・日時・件数', async () => {
    const s = await seeded();
    const { file, conflicts } = await buildBackup(s.internals.db, APP, NOW);
    expect(file.format).toBe(BACKUP_FORMAT);
    expect(file.app).toEqual({ name: 'jazz-phrase-lab', ...APP });
    expect(file.exportedAt).toBe(NOW.toISOString());
    expect(file.count).toBe(3);
    expect(file.phrases.map((p) => p.id).sort()).toEqual(['a', 'b', 'c']);
    expect(file.phrases.find((p) => p.id === 'c')!.deleted).toBe(true);
    for (const p of file.phrases) expect(p).not.toHaveProperty('sync');
    expect(conflicts).toBe(0);
    // 文字にして読み戻すと同じ
    const back = readBackup(backupText(file));
    expect(back).toEqual({ ok: true, file });
  });

  it('片付いていない競合の版は入れず、件数だけ知らせる', async () => {
    const s = await seeded();
    const { db } = s.internals;
    await db.conflicts.put({ conflictId: 'k', phraseId: 'a', baseRev: 0, serverRev: 1, doc: {}, device: 'x', resolved: false, createdAt: NOW.toISOString() });
    await db.conflicts.put({ conflictId: 'k2', phraseId: 'b', baseRev: 0, serverRev: 1, doc: {}, device: 'x', resolved: true, createdAt: NOW.toISOString() });
    const { file, conflicts } = await buildBackup(db, APP, NOW);
    expect(conflicts).toBe(1);
    expect(JSON.stringify(file)).not.toContain('"conflictId"');
  });

  it('最後に書き出した日は、この端末のDBに覚える', async () => {
    const s = fresh();
    expect(await lastBackupAt(s.internals.db)).toBeNull();
    await markBackedUp(s.internals.db, NOW);
    expect(await lastBackupAt(s.internals.db)).toBe(NOW.toISOString());
  });
});

describe('ファイルを読む（壊れた・形が違う・新しい形）', () => {
  const ok = (): BackupFile => ({ format: 1, app: { name: 'jazz-phrase-lab', ...APP }, exportedAt: NOW.toISOString(), count: 0, phrases: [] });
  it('JSONでない', () => {
    expect(readBackup('<?xml version="1.0"?>')).toEqual({ ok: false, error: { kind: 'not-json' } });
    expect(readBackup('')).toEqual({ ok: false, error: { kind: 'not-json' } });
  });
  it('JSONだがバックアップの形でない（MusicXMLや他のアプリのJSON）', () => {
    expect(readBackup('[]')).toEqual({ ok: false, error: { kind: 'not-backup' } });
    expect(readBackup('{"a":1}')).toEqual({ ok: false, error: { kind: 'not-backup' } });
    expect(readBackup(JSON.stringify({ ...ok(), app: { name: 'other' } }))).toEqual({ ok: false, error: { kind: 'not-backup' } });
  });
  it('このアプリより新しい形のファイル', () => {
    expect(readBackup(JSON.stringify({ ...ok(), format: BACKUP_FORMAT + 1 }))).toEqual({ ok: false, error: { kind: 'format-too-new', format: BACKUP_FORMAT + 1 } });
  });
  it('形の版や中身の並びがおかしい', () => {
    for (const bad of [{ ...ok(), format: 0 }, { ...ok(), format: '1' }, { ...ok(), phrases: {} }]) {
      const r = readBackup(JSON.stringify(bad));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.kind).toBe('broken');
    }
  });
});

describe('戻す前の件数（設計§5.3・判断点2・3）', () => {
  it('ないものは足す・同じものは飛ばす・中身が違えば別名で足す', async () => {
    const s = await seeded();
    const { file } = await buildBackup(s.internals.db, APP, NOW);
    // 端末側：a はそのまま、b は楽譜を直した、c は消えた（別の端末のDBを想定）
    const t = fresh();
    await t.save(phrase('a', '2026-12-09T05:00:00.000Z'));
    await t.save(phrase('b', '2026-12-09T05:00:00.000Z'));
    const existing = new Map((await t.internals.db.phrases.toArray()).map((r) => [r.id, r] as const));
    const plan = planRestore(file, existing);
    expect(plan.add.map((p) => p.id)).toEqual(['c']);
    expect(plan.skip.map((p) => p.id)).toEqual(['a']);
    expect(plan.rename.map((p) => p.id)).toEqual(['b']);
    expect(plan.tooNew).toEqual([]);
    expect(plan.broken).toEqual([]);
  });

  it('ゴミ箱の印と日時だけの違いは「同じ」（飛ばす）。タイトル・タグの違いは「違う」', () => {
    const a = phrase('a', '2026-12-08T01:00:00.000Z');
    const moved: typeof a = { ...a, deleted: true, updatedAt: NOW.toISOString(), createdAt: NOW.toISOString() };
    expect(sameContent(a, moved)).toBe(true);
    expect(sameContent(a, { ...a, title: '別の名前' })).toBe(false);
    expect(sameContent(a, { ...a, meta: { ...a.meta, tags: ['ii-V'] } })).toBe(false);
    expect(sameContent(a, { ...a, score: other() })).toBe(false);
    // 項目の並び順が違うだけなら同じ
    const reordered = JSON.parse(JSON.stringify({ meta: a.meta, title: a.title, score: a.score }));
    expect(sameContent(a, { ...a, ...reordered })).toBe(true);
  });

  it('新しい形のフレーズは戻さない。読めない1件だけ戻さず理由を出す（他は戻す）', () => {
    const good = phrase('g', '2026-12-08T01:00:00.000Z');
    const { sync: _s, ...g } = good;
    const newer = { ...g, id: 'n', schema: SCHEMA + 1 };
    const badScore = { ...g, id: 'x', title: '壊れた楽譜', score: { ...emptyScore(), measures: 'no' } } as never;
    const file: BackupFile = { format: 1, app: { name: 'jazz-phrase-lab', ...APP }, exportedAt: NOW.toISOString(), count: 4, phrases: [g, newer, badScore, 42 as never] };
    const plan = planRestore(file, new Map());
    expect(plan.add.map((p) => p.id)).toEqual(['g']);
    expect(plan.tooNew.map((p) => p.id)).toEqual(['n']);
    expect(plan.broken).toHaveLength(2);
    expect(plan.broken[0]).toMatchObject({ id: 'x', title: '壊れた楽譜' });
    expect(plan.broken[0]!.reason).not.toBe('');
    expect(plan.broken[1]!.id).toBeUndefined();
  });

  it('ファイルの中に同じidが2つ：中身が同じなら1つ、違えば2つ目を別名で', () => {
    const { sync: _s, ...a } = phrase('a', '2026-12-08T01:00:00.000Z');
    const file: BackupFile = { format: 1, app: { name: 'jazz-phrase-lab', ...APP }, exportedAt: NOW.toISOString(), count: 3, phrases: [a, { ...a }, { ...a, title: '別' }] };
    const plan = planRestore(file, new Map());
    expect(plan.add.map((p) => p.title)).toEqual([a.title]);
    expect(plan.skip).toHaveLength(1);
    expect(plan.rename.map((p) => p.title)).toEqual(['別']);
  });

  it('端末側の1件が壊れている・新しい版のときは、上書きせず別名で足す', () => {
    const { sync: _s, ...a } = phrase('a', '2026-12-08T01:00:00.000Z');
    const file: BackupFile = { format: 1, app: { name: 'jazz-phrase-lab', ...APP }, exportedAt: NOW.toISOString(), count: 1, phrases: [a] };
    const existing = new Map<string, Raw>([['a', { id: 'a', schema: SCHEMA + 1, title: 'x' }]]);
    expect(planRestore(file, existing).rename.map((p) => p.id)).toEqual(['a']);
  });
});

describe('戻す（設計§5.3）', () => {
  it('往復：書き出す→空の端末に戻す→中身が一致し、全部が送信待ちになる', async () => {
    const s = await seeded();
    const { file } = await buildBackup(s.internals.db, APP, NOW);
    const read = readBackup(backupText(file));
    if (!read.ok) throw new Error('読めない');
    const t = fresh();
    const done = await applyRestore(t.internals, read.file, { newId: ids(), now: () => NOW });
    expect(done).toMatchObject({ add: 3, skip: 0, rename: 0, tooNew: 0, broken: 0 });
    for (const p of file.phrases) {
      const got = (await t.get(p.id))!.phrase;
      const { sync, ...rest } = got;
      expect(rest).toEqual(p);
      expect(sync).toMatchObject({ rev: 0, dirty: true, pendingOp: null, conflict: false });
    }
    const heads = await t.heads();
    expect(heads.map((h) => h.id).sort()).toEqual(['a', 'b', 'c']);
    expect(heads.every((h) => h.sync === 'pending')).toBe(true);
    expect(heads.find((h) => h.id === 'c')!.deleted).toBe(true);
    // もう一度戻しても、全部「飛ばす」で増えない
    const again = await applyRestore(t.internals, read.file, { newId: ids(), now: () => NOW });
    expect(again).toMatchObject({ add: 0, skip: 3, rename: 0 });
    expect(await t.internals.db.phrases.count()).toBe(3);
  });

  it('同じidで中身が違う：上書きせず、新しいidで「元の名前（復元）」として足す', async () => {
    const s = await seeded();
    const { file } = await buildBackup(s.internals.db, APP, NOW);
    const t = fresh();
    const mine = await t.save({ ...phrase('b', '2026-12-09T05:00:00.000Z'), title: 'いまのb' });
    const done = await applyRestore(t.internals, file, { newId: ids(), now: () => NOW });
    expect(done).toMatchObject({ add: 2, rename: 1 });
    const kept = (await t.get('b'))!.phrase;
    expect(kept.title).toBe('いまのb');
    expect(kept.score).toEqual(mine.score);
    const restored = (await t.get('new-1'))!.phrase;
    const fromFile = file.phrases.find((p) => p.id === 'b')!;
    expect(restored.title).toBe(`${fromFile.title}（復元）`);
    expect(restored.score).toEqual(fromFile.score);
    expect(restored.meta.tags).toEqual(['ii-V']);
    expect(restored.updatedAt).toBe(NOW.toISOString());
    expect(restored.sync).toMatchObject({ rev: 0, dirty: true });
  });

  it('途中で書けなくなったら、1件も書かない（まとめて1回の書き込み）', async () => {
    const s = await seeded();
    const { file } = await buildBackup(s.internals.db, APP, NOW);
    const t = fresh();
    let calls = 0;
    const failing = { db: t.internals.db, put: (raw: Raw) => (++calls === 2 ? Promise.reject(new Error('書けない')) : t.internals.put(raw)) };
    await expect(applyRestore(failing, file, { newId: ids(), now: () => NOW })).rejects.toThrow();
    expect(await t.internals.db.phrases.count()).toBe(0);
    expect(await t.internals.db.heads.count()).toBe(0);
  });
});
