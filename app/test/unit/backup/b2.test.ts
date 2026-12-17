// Phase 5 B2 バックアップの残り（設計§7）：形式2（設定・練習の記録）の書き出し・読み込み・戻す規則
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { buildBackup, backupText, readSettings } from '../../../src/backup/export';
import { BACKUP_FORMAT, type BackupFile, type BackupSettings } from '../../../src/backup/format';
import { applyRestore, applySettings, planRestore, readBackup } from '../../../src/backup/restore';
import type { PracticeEvent } from '../../../src/practice/events';
import { DEFAULT_PRACTICE, DEFAULT_RANGE, PRACTICE_DEFAULTS_KEY, RANGE_KEY, loadDefaults, loadRange } from '../../../src/practice/settings';
import { THEME_KEY } from '../../../src/screens/settings/theme';
import { createLocalStore } from '../../../src/storage/local';
import { phrase } from '../storage/helpers';

let n = 0;
const fresh = () => createLocalStore(`b2-${n++}`, { legacy: null });
const APP = { version: '0.0.1', commit: 'abc1234' };
const NOW = new Date('2026-12-18T00:00:00.000Z');
const ids = () => {
  let i = 0;
  return () => `new-${++i}`;
};

/** localStorage の代わり */
function memory(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    map: m,
  };
}

const ev = (id: string, phraseId: string, over: Partial<PracticeEvent> = {}): PracticeEvent => ({
  id,
  phraseId,
  startedAt: '2026-12-17T10:00:00.000Z',
  seconds: 30,
  kind: 'play',
  key: 0,
  bpm: 160,
  plays: 2,
  completed: true,
  device: 'PC',
  ...over,
});

const SETTINGS: BackupSettings = {
  practiceDefaults: { ...DEFAULT_PRACTICE, bpm: 200, swing: 0.62, metronome: false, countIn: 1 },
  range: { low: 45, high: 72 },
  theme: 'dark',
};

async function seeded() {
  const s = fresh();
  await s.save(phrase('a', '2026-12-17T01:00:00.000Z'));
  await s.save({ ...phrase('b', '2026-12-17T02:00:00.000Z'), meta: { ...phrase('b', '').meta, mastery: { '0': 'mastered' }, collections: [{ name: 'ii-V', order: 0 }] } });
  await s.addPracticeEvent!(ev('e1', 'a'));
  await s.addPracticeEvent!(ev('e2', 'b', { kind: 'twelve', key: 5, startedAt: '2026-12-17T11:00:00.000Z' }));
  return s;
}

const v2 = (over: Partial<BackupFile> = {}): BackupFile => ({
  format: 2,
  app: { name: 'jazz-phrase-lab', ...APP },
  exportedAt: NOW.toISOString(),
  count: 0,
  phrases: [],
  settings: SETTINGS,
  practiceEvents: [],
  ...over,
});

describe('書き出し（形式2）', () => {
  it('書き出す形式は2。練習の記録を全部（古い順）と、設定を入れる。ログインの情報・端末の名前は入れない', async () => {
    const s = await seeded();
    const { file } = await buildBackup(s.internals.db, APP, NOW, { settings: SETTINGS });
    expect(BACKUP_FORMAT).toBe(2);
    expect(file.format).toBe(2);
    expect(file.practiceEvents!.map((e) => e.id)).toEqual(['e1', 'e2']);
    expect(file.settings).toEqual(SETTINGS);
    expect(Object.keys(file.settings!).sort()).toEqual(['practiceDefaults', 'range', 'theme']);
    // 習熟度・コレクションはフレーズの中なので、そのまま入る
    expect(file.phrases.find((p) => p.id === 'b')!.meta).toMatchObject({ mastery: { '0': 'mastered' }, collections: [{ name: 'ii-V', order: 0 }] });
    expect(readBackup(backupText(file))).toEqual({ ok: true, file });
  });

  it('設定は端末の覚え場所（localStorage）から読む。覚えていなければ既定の値', () => {
    expect(readSettings(memory())).toEqual({ practiceDefaults: loadDefaults(memory()), range: DEFAULT_RANGE, theme: 'system' });
    const st = memory({ [PRACTICE_DEFAULTS_KEY]: JSON.stringify({ bpm: 200 }), [RANGE_KEY]: JSON.stringify({ low: 45, high: 72 }), [THEME_KEY]: 'dark' });
    const got = readSettings(st);
    expect(got.practiceDefaults.bpm).toBe(200);
    expect(got.range).toEqual({ low: 45, high: 72 });
    expect(got.theme).toBe('dark');
  });
});

describe('ファイルを読む（形式1・2）', () => {
  it('形式1のファイルは今までどおり読める（練習の記録と設定はないだけ）', () => {
    const r = readBackup(JSON.stringify({ format: 1, app: { name: 'jazz-phrase-lab', ...APP }, exportedAt: NOW.toISOString(), count: 0, phrases: [] }));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.file.settings).toBeUndefined();
      expect(r.file.practiceEvents).toBeUndefined();
    }
  });
  it('形式3以上は「アプリを更新してから」', () => {
    expect(readBackup(JSON.stringify(v2({ format: 3 })))).toEqual({ ok: false, error: { kind: 'format-too-new', format: 3 } });
  });
  it('設定の値は使える範囲に直して読む。形の違う設定は「設定なし」として読む', () => {
    const r = readBackup(JSON.stringify(v2({ settings: { practiceDefaults: { bpm: 9999 }, range: { low: 80, high: 30 }, theme: 'purple' } as never })));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.file.settings!.practiceDefaults.bpm).toBe(320);
    expect(r.file.settings!.range).toEqual({ low: 30, high: 80 });
    expect(r.file.settings!.theme).toBe('system');
    const bad = readBackup(JSON.stringify(v2({ settings: 'x' as never })));
    expect(bad.ok && bad.file.settings).toBeUndefined();
  });
  it('練習の記録が並びでなければ壊れたファイル', () => {
    const r = readBackup(JSON.stringify(v2({ practiceEvents: {} as never })));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.kind).toBe('broken');
  });
});

describe('戻す前の件数（練習の記録）', () => {
  it('ないidは足す・あるidは飛ばす・読めない1行は戻さず数える。ファイルの中の同じidは1つ', () => {
    const file = v2({ practiceEvents: [ev('e1', 'a'), ev('e2', 'a'), ev('e2', 'a'), { ...ev('x', 'a'), seconds: -1 }, 7 as never] });
    const plan = planRestore(file, new Map(), new Set(['e1']));
    expect(plan.events.add.map((e) => e.id)).toEqual(['e2']);
    expect(plan.events.skip).toBe(2);
    expect(plan.events.broken).toBe(2);
  });
  it('形式1のファイルは記録0件', () => {
    const plan = planRestore({ ...v2(), format: 1, settings: undefined, practiceEvents: undefined }, new Map());
    expect(plan.events).toEqual({ add: [], skip: 0, broken: 0 });
  });
});

describe('戻す（練習の記録）', () => {
  it('往復：空の端末に戻すと記録が全部入る。2回戻しても二重にならない', async () => {
    const s = await seeded();
    const { file } = await buildBackup(s.internals.db, APP, NOW, { settings: SETTINGS });
    const t = fresh();
    const done = await applyRestore(t.internals, file, { newId: ids(), now: () => NOW });
    expect(done).toMatchObject({ add: 2, events: 2, eventsSkip: 0 });
    expect(await t.practiceEvents!()).toEqual(await s.practiceEvents!());
    const again = await applyRestore(t.internals, file, { newId: ids(), now: () => NOW });
    expect(again).toMatchObject({ add: 0, skip: 2, events: 0, eventsSkip: 2 });
    expect(await t.internals.db.practice_events.count()).toBe(2);
  });

  it('フレーズが「（復元）」の別名で足されても、記録は元のidのフレーズに付けたまま', async () => {
    const s = await seeded();
    const { file } = await buildBackup(s.internals.db, APP, NOW, { settings: SETTINGS });
    const t = fresh();
    await t.save({ ...phrase('a', '2026-12-17T05:00:00.000Z'), title: 'いまのa' });
    const done = await applyRestore(t.internals, file, { newId: ids(), now: () => NOW });
    expect(done).toMatchObject({ rename: 1, events: 2 });
    expect((await t.practiceEvents!('a')).map((e) => e.id)).toEqual(['e1']);
    expect(await t.practiceEvents!('new-1')).toEqual([]);
  });

  it('途中で書けなくなったら、フレーズも記録も1件も書かない', async () => {
    const s = await seeded();
    const { file } = await buildBackup(s.internals.db, APP, NOW, { settings: SETTINGS });
    const t = fresh();
    let calls = 0;
    const failing = { db: t.internals.db, put: (raw: never) => (++calls === 2 ? Promise.reject(new Error('書けない')) : t.internals.put(raw)) };
    await expect(applyRestore(failing, file, { newId: ids(), now: () => NOW })).rejects.toThrow();
    expect(await t.internals.db.phrases.count()).toBe(0);
    expect(await t.internals.db.practice_events.count()).toBe(0);
  });

  it('戻すのは記録だけ（フレーズは全部同じ）でも書ける', async () => {
    const s = await seeded();
    const { file } = await buildBackup(s.internals.db, APP, NOW, { settings: SETTINGS });
    await s.internals.db.practice_events.clear();
    const done = await applyRestore(s.internals, file, { newId: ids(), now: () => NOW });
    expect(done).toMatchObject({ add: 0, skip: 2, events: 2 });
  });
});

describe('設定を戻す（「設定も戻す」を選んだときだけ）', () => {
  it('既定の練習設定・音域・テーマを書く。テーマは画面にも反映する', () => {
    const st = memory();
    const themes: string[] = [];
    applySettings(SETTINGS, { storage: st, setTheme: (t) => themes.push(t) });
    const d = loadDefaults(st);
    expect([d.bpm, d.swing, d.metronome, d.countIn]).toEqual([200, 0.62, false, 1]);
    expect(loadRange(st)).toEqual({ low: 45, high: 72 });
    expect(themes).toEqual(['dark']);
  });
  it('applyRestore は設定を書かない（端末の設定はそのまま）', async () => {
    const s = await seeded();
    const { file } = await buildBackup(s.internals.db, APP, NOW, { settings: SETTINGS });
    const t = fresh();
    const done = await applyRestore(t.internals, file, { newId: ids(), now: () => NOW });
    expect(done).not.toHaveProperty('settings');
  });
});
