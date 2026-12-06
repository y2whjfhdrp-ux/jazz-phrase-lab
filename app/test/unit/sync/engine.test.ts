// 同期の部品の芯（F1）：送る・取り込む・再送・競合・取り込みで上書きしない・古い版のアプリ。
// 2台（PC役・iPad役）を、それぞれ別の端末のDBと同じ偽のクラウドで動かす。
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { createLocalStore, userDbName, DEVICE_DB, LEGACY_DB } from '../../../src/storage/local';
import { createSyncEngine } from '../../../src/sync/engine';
import { withSync } from '../../../src/sync/store';
import { SCHEMA } from '../../../src/storage/types';
import { phrase, putRaw } from '../storage/helpers';
import { fakeCloud } from './fake-cloud';

let n = 0;
const opened: { close(): void }[] = [];
afterEach(() => {
  opened.splice(0).forEach((s) => s.close());
});

function device(cloud: ReturnType<typeof fakeCloud>, name: string, opts: { signedIn?: () => boolean; dbName?: string; legacy?: string[] | null; debounceMs?: number } = {}) {
  const local = createLocalStore(opts.dbName ?? `sync-test-${++n}-${name}`, { legacy: opts.legacy ?? null });
  opened.push(local);
  const engine = createSyncEngine({ local: local.internals, remote: cloud.remote(), device: name, signedIn: async () => (opts.signedIn ? opts.signedIn() : true), debounceMs: opts.debounceMs ?? 60_000, retryMinMs: 60_000, pollMs: 0 });
  opened.push({ close: () => engine.stop() });
  return { store: withSync(local, engine), engine, local };
}

const at = (m: number) => `2026-12-06T10:${String(m).padStart(2, '0')}:00.000Z`;

describe('同期の部品（F1）', () => {
  it('PCで作って送る→iPadが取り込む。両方「同期済み」', async () => {
    const cloud = fakeCloud();
    const pc = device(cloud, 'pc');
    const ipad = device(cloud, 'ipad');
    await pc.store.save(phrase('p1', at(1)));
    expect((await pc.store.get('p1'))!.phrase.sync).toMatchObject({ dirty: true, rev: 0 });
    expect(await pc.engine.syncNow()).toEqual({ ok: true });
    expect(cloud.phrases.get('p1')).toMatchObject({ rev: 1, title: 'フレーズ p1' });
    expect(cloud.phrases.get('p1')!.doc).not.toHaveProperty('sync');
    expect((await pc.store.get('p1'))!.phrase.sync).toMatchObject({ dirty: false, rev: 1, pendingOp: null, from: 'me' });
    expect(await pc.store.status()).toEqual({ kind: 'synced' });

    await ipad.engine.syncNow();
    const got = await ipad.store.get('p1');
    expect(got!.phrase.title).toBe('フレーズ p1');
    expect(got!.phrase.sync).toMatchObject({ dirty: false, rev: 1, from: 'cloud' });
    expect((await ipad.store.heads()).map((h) => [h.id, h.sync])).toEqual([['p1', 'synced']]);
  });

  it('保存の後は、待ってから自動で送る（schedule）', async () => {
    const cloud = fakeCloud();
    const pc = device(cloud, 'pc', { debounceMs: 5 });
    await pc.store.save(phrase('p1', at(1)));
    await new Promise((r) => setTimeout(r, 80));
    expect(cloud.phrases.get('p1')?.rev).toBe(1);
  });

  it('返事が届かなくても、同じ送信番号で送り直すので1件のまま・競合にならない', async () => {
    const cloud = fakeCloud();
    const pc = device(cloud, 'pc');
    await pc.store.save(phrase('p1', at(1)));
    cloud.loseNextAnswer = true;
    expect((await pc.engine.syncNow()).ok).toBe(false);
    expect((await pc.store.get('p1'))!.phrase.sync.pendingOp).toBeTruthy();
    expect(await pc.engine.syncNow()).toEqual({ ok: true });
    expect(cloud.phrases.size).toBe(1);
    expect(cloud.phrases.get('p1')!.rev).toBe(1);
    expect(cloud.conflicts.size).toBe(0);
    expect((await pc.store.get('p1'))!.phrase.sync).toMatchObject({ dirty: false, rev: 1, pendingOp: null });
  });

  it('送れないとき：端末には残り、理由が出る。つながったら送られる', async () => {
    const cloud = fakeCloud();
    const pc = device(cloud, 'pc');
    cloud.offline = true;
    await pc.store.save(phrase('p1', at(1)));
    expect(await pc.engine.syncNow()).toEqual({ ok: false, reason: 'offline' });
    expect(await pc.store.status()).toEqual({ kind: 'pending', count: 1, reason: 'offline' });
    cloud.offline = false;
    expect((await pc.engine.syncNow()).ok).toBe(true);
    expect(await pc.store.status()).toEqual({ kind: 'synced' });
  });

  it('ログインしていなければ通信しない（理由：ログインしていません）', async () => {
    const cloud = fakeCloud();
    const pc = device(cloud, 'pc', { signedIn: () => false });
    await pc.store.save(phrase('p1', at(1)));
    expect(await pc.engine.syncNow()).toEqual({ ok: false, reason: 'signed-out' });
    expect(cloud.calls).toBe(0);
  });

  it('両方で直したら、後から送った側は「競合あり」：クラウドの版を表示し、自分の版は競合の版として残る', async () => {
    const cloud = fakeCloud();
    const pc = device(cloud, 'pc');
    const ipad = device(cloud, 'ipad');
    await pc.store.save(phrase('p1', at(1)));
    await pc.engine.syncNow();
    await ipad.engine.syncNow();
    const base = (await pc.store.get('p1'))!.phrase;
    await pc.store.save({ ...base, title: 'PCで直した', updatedAt: at(2) });
    const onIpad = (await ipad.store.get('p1'))!.phrase;
    await ipad.store.save({ ...onIpad, title: 'iPadで直した', updatedAt: at(3) });
    await pc.engine.syncNow();
    await ipad.engine.syncNow();

    expect(cloud.phrases.get('p1')).toMatchObject({ rev: 2, title: 'PCで直した' });
    expect([...cloud.conflicts.values()].map((c) => c.title)).toEqual(['iPadで直した']);
    const after = (await ipad.store.get('p1'))!.phrase;
    expect(after.title).toBe('PCで直した');
    expect(after.sync).toMatchObject({ conflict: true, dirty: false, rev: 2 });
    expect((await ipad.store.heads())[0]!.sync).toBe('conflict');
    expect(await ipad.store.status()).toEqual({ kind: 'conflict', count: 1 });
    const kept = await ipad.local.internals.db.conflicts.toArray();
    expect(kept.map((c) => (c.doc as { title: string }).title)).toEqual(['iPadで直した']);
    // PCも取り込みで競合を知る
    await pc.engine.syncNow();
    expect((await pc.store.get('p1'))!.phrase.sync.conflict).toBe(true);
  });

  it('送信待ちの編集があるフレーズは、取り込みで上書きしない（送ると競合になり、どちらも消えない）', async () => {
    const cloud = fakeCloud();
    const pc = device(cloud, 'pc');
    const ipad = device(cloud, 'ipad');
    await pc.store.save(phrase('p1', at(1)));
    await pc.engine.syncNow();
    await ipad.engine.syncNow();
    const onIpad = (await ipad.store.get('p1'))!.phrase;
    await ipad.store.save({ ...onIpad, title: 'iPad（未送信）', updatedAt: at(3) });
    await pc.store.save({ ...(await pc.store.get('p1'))!.phrase, title: 'PC', updatedAt: at(2) });
    await pc.engine.syncNow();
    // 送るより先に取り込みが起きても、iPadの未送信の編集はそのまま
    await ipad.engine.pull();
    expect((await ipad.store.get('p1'))!.phrase.title).toBe('iPad（未送信）');
    // 送ると競合になり、クラウドにはどちらの版も残る
    await ipad.engine.syncNow();
    expect(cloud.phrases.get('p1')!.title).toBe('PC');
    expect([...cloud.conflicts.values()].map((c) => c.title)).toEqual(['iPad（未送信）']);
  });

  it('開いている間に取り込みで別の版になっていたら、画面の古い版をもとに保存する（黙って上書きせず、競合にする）', async () => {
    const cloud = fakeCloud();
    const pc = device(cloud, 'pc');
    const ipad = device(cloud, 'ipad');
    await pc.store.save(phrase('p1', at(1)));
    await pc.engine.syncNow();
    await ipad.engine.syncNow();
    const openOnIpad = (await ipad.store.get('p1'))!.phrase; // iPadの画面が開いた（版1）
    await pc.store.save({ ...(await pc.store.get('p1'))!.phrase, title: 'PCの版2', updatedAt: at(2) });
    await pc.engine.syncNow();
    await ipad.engine.syncNow(); // 裏で版2を取り込む（画面は版1のまま）
    await ipad.store.save({ ...openOnIpad, title: 'iPadの画面から', updatedAt: at(3) });
    await ipad.engine.syncNow();
    expect(cloud.phrases.get('p1')).toMatchObject({ rev: 2, title: 'PCの版2' });
    expect([...cloud.conflicts.values()].map((c) => c.title)).toEqual(['iPadの画面から']);
  });

  it('自分が送って版が進んだ後に、画面が古い記録のまま保存しても、自分と競合しない', async () => {
    const cloud = fakeCloud();
    const pc = device(cloud, 'pc');
    const opened = await pc.store.save(phrase('p1', at(1))); // 画面の記録は版0
    await pc.engine.syncNow(); // 版1になる
    await pc.store.save({ ...opened, title: '続けて直す', updatedAt: at(2) });
    await pc.engine.syncNow();
    expect(cloud.conflicts.size).toBe(0);
    expect(cloud.phrases.get('p1')).toMatchObject({ rev: 2, title: '続けて直す' });
  });

  it('ゴミ箱に入れたことも送られ、もう一方で一覧から消える', async () => {
    const cloud = fakeCloud();
    const pc = device(cloud, 'pc');
    const ipad = device(cloud, 'ipad');
    await pc.store.save(phrase('p1', at(1)));
    await pc.engine.syncNow();
    await ipad.engine.syncNow();
    await pc.store.trash('p1');
    await pc.engine.syncNow();
    await ipad.engine.syncNow();
    expect(cloud.phrases.get('p1')).toMatchObject({ rev: 2, deleted: true });
    expect((await ipad.store.heads())[0]).toMatchObject({ id: 'p1', deleted: true, sync: 'synced' });
  });

  it('新しい版のアプリで保存されたものは取り込むと読むだけ。古い版のアプリの上書きはクラウドが断り、端末には残る', async () => {
    const cloud = fakeCloud();
    const newer = device(cloud, 'new');
    const old = device(cloud, 'old');
    // 新しい版のアプリが版3で保存した（ここでは中身を直接クラウドに置く）
    await newer.engine.syncNow();
    const p = phrase('p1', at(1));
    const { sync: _s, ...doc } = { ...p, schema: SCHEMA + 1 };
    await cloud.remote().push({ op: 'op-new', id: 'p1', baseRev: 0, doc, device: 'new' });
    await old.engine.syncNow();
    expect((await old.store.get('p1'))!.readOnly).toBe(true);
    expect((await old.store.heads())[0]!.readOnly).toBe(true);

    // 古いアプリが（同じidを）版2で直して送る → 断られる
    const p2 = phrase('p2', at(1));
    await old.store.save(p2);
    await old.engine.syncNow();
    const { sync: _t, ...doc2 } = { ...p2, schema: SCHEMA + 1 };
    await cloud.remote().push({ op: 'op-new2', id: 'p2', baseRev: 1, doc: doc2, device: 'new' });
    await old.store.save({ ...(await old.store.get('p2'))!.phrase, title: '古いアプリで直した', updatedAt: at(5) });
    expect(await old.engine.syncNow()).toEqual({ ok: false, reason: 'outdated' });
    expect(cloud.phrases.get('p2')!.schema).toBe(SCHEMA + 1);
    const kept = (await old.store.get('p2'))!.phrase;
    expect(kept.title).toBe('古いアプリで直した');
    expect(kept.sync).toMatchObject({ dirty: true, outdated: true });
  });

  it('本人のDB：初めて開いたとき、F0の端末のDBとPhase 1のDBから写し、全部を送信待ち（版0）にする', async () => {
    const legacyRow = { id: 'old1', title: 'Phase 1', score: phrase('x', at(1)).score, createdAt: at(1), updatedAt: at(1) };
    await putRaw(LEGACY_DB, 'phrases', [legacyRow], 1);
    const f0 = createLocalStore(DEVICE_DB, { legacy: null });
    await f0.save({ ...phrase('dev1', at(2)), sync: { rev: 4, dirty: false, pendingOp: null, conflict: false } });
    f0.close();
    const cloud = fakeCloud();
    const me = device(cloud, 'pc', { dbName: userDbName('u1'), legacy: [DEVICE_DB, LEGACY_DB] });
    const heads = await me.store.heads();
    expect(heads.map((h) => [h.id, h.sync]).sort()).toEqual([
      ['dev1', 'pending'],
      ['old1', 'pending'],
    ]);
    expect((await me.store.get('dev1'))!.phrase.sync).toMatchObject({ rev: 0, dirty: true });
    await me.engine.syncNow();
    expect([...cloud.phrases.keys()].sort()).toEqual(['dev1', 'old1']);
    expect(await me.store.status()).toEqual({ kind: 'synced' });
  });
});
