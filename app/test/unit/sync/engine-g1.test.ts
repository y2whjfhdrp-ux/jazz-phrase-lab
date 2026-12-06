// 同期の本番化（G1）：送り直しの間隔・30秒の見回り・自動で送り直さない理由・送りかけの競合の片付け・新しい版の知らせ。
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { createLocalStore } from '../../../src/storage/local';
import { backoff, createSyncEngine, type SyncEngineOptions } from '../../../src/sync/engine';
import type { Remote } from '../../../src/sync/remote';
import { withSync } from '../../../src/sync/store';
import { SCHEMA } from '../../../src/storage/types';
import { phrase } from '../storage/helpers';
import { fakeCloud } from './fake-cloud';

let n = 0;
const opened: { close(): void }[] = [];
afterEach(() => {
  opened.splice(0).forEach((s) => s.close());
});

function device(remote: Remote, name: string, opts: Partial<Omit<SyncEngineOptions, 'signedIn'>> & { signedIn?: () => boolean } = {}) {
  const local = createLocalStore(`g1-test-${++n}-${name}`, { legacy: null });
  opened.push(local);
  const engine = createSyncEngine({
    debounceMs: 60_000,
    retryMinMs: 60_000,
    pollMs: 0,
    ...opts,
    local: local.internals,
    remote,
    device: name,
    signedIn: async () => (opts.signedIn ? opts.signedIn() : true),
  });
  opened.push({ close: () => engine.stop() });
  return { store: withSync(local, engine), engine, local };
}

const at = (m: number) => `2026-12-06T10:${String(m).padStart(2, '0')}:00.000Z`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(f: () => boolean | Promise<boolean>, ms = 2000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await f()) return;
    await sleep(5);
  }
  throw new Error('時間切れ');
}

describe('送り直しの間隔（G1）', () => {
  it('2秒から2倍ずつ、60秒で止まる', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 20].map((f) => backoff(f, 2000, 60000))).toEqual([2000, 4000, 8000, 16000, 32000, 60000, 60000, 60000]);
  });

  it('失敗が続くと待ち時間が延び、成功すると最初に戻る。理由と次の時刻が状態に出る', async () => {
    const cloud = fakeCloud();
    const pc = device(cloud.remote(), 'pc', { retryMinMs: 40, retryMaxMs: 1000 });
    cloud.offline = true;
    await pc.store.save(phrase('p1', at(1)));
    pc.engine.start();
    await until(() => cloud.calls >= 1);
    await until(() => pc.engine.retryAt() !== null);
    const first = pc.engine.retryAt()! - Date.now();
    expect(first).toBeLessThanOrEqual(40);
    const st = await pc.store.status();
    expect(st).toMatchObject({ kind: 'pending', count: 1, reason: 'offline' });
    expect(st.kind === 'pending' && st.retryAt).toBeTruthy();
    // 自動で送り直す（2回目の失敗で80ミリ秒、3回目で160ミリ秒）
    await until(() => cloud.calls >= 3, 3000);
    await until(() => pc.engine.retryAt() !== null);
    const third = pc.engine.retryAt()! - Date.now();
    expect(third).toBeGreaterThan(80);
    // つながると、次の送り直しで届き、待ち時間は消える
    cloud.offline = false;
    await until(async () => cloud.phrases.has('p1'), 3000);
    // 理由は、送って取り込み終わるまで残る（途中で消えない）
    await until(async () => (await pc.store.status()).kind === 'synced', 3000);
    expect(pc.engine.retryAt()).toBeNull();
    expect(pc.engine.lastReason()).toBeNull();
  });

  it('「今すぐ送る」：待たずに送る（待ち時間も最初に戻る）', async () => {
    const cloud = fakeCloud();
    const pc = device(cloud.remote(), 'pc', { retryMinMs: 60_000 });
    cloud.offline = true;
    await pc.store.save(phrase('p1', at(1)));
    pc.engine.start();
    await until(() => pc.engine.retryAt() !== null);
    cloud.offline = false;
    await pc.store.syncNow!();
    expect(cloud.phrases.get('p1')?.rev).toBe(1);
    expect(pc.engine.retryAt()).toBeNull();
  });

  it('ログインしていない・未許可・アプリの更新が必要なときは、自動では送り直さない', async () => {
    const cloud = fakeCloud();
    const out = device(cloud.remote(), 'out', { retryMinMs: 10, signedIn: () => false });
    await out.store.save(phrase('p1', at(1)));
    out.engine.start();
    await sleep(60);
    expect(out.engine.retryAt()).toBeNull();
    expect(out.engine.lastReason()).toBe('signed-out');

    const remote = cloud.remote();
    let calls = 0;
    const deny: Remote = {
      ...remote,
      async push() {
        calls++;
        const { RemoteError } = await import('../../../src/sync/remote');
        throw new RemoteError('not-allowed', 'permission denied', 403, '42501');
      },
    };
    const x = device(deny, 'x', { retryMinMs: 10 });
    await x.store.save(phrase('p2', at(1)));
    x.engine.start();
    await sleep(80);
    expect(calls).toBe(1);
    expect(x.engine.lastReason()).toBe('not-allowed');
    expect(x.engine.retryAt()).toBeNull();
  });

  it('見回り：画面が見えている間は、決めた間隔ごとに別の端末の変更を取り込む', async () => {
    const cloud = fakeCloud();
    const pc = device(cloud.remote(), 'pc');
    const ipad = device(cloud.remote(), 'ipad', { pollMs: 30 });
    ipad.engine.start();
    await pc.store.save(phrase('p1', at(1)));
    await pc.engine.syncNow();
    await until(async () => (await ipad.store.heads()).length === 1);
    ipad.engine.stop();
    const before = cloud.calls;
    await sleep(100);
    expect(cloud.calls).toBe(before);
  });
});

describe('送りかけの競合の片付け（G1、POC-10の実機で見つけた件）', () => {
  it('打っている途中に送った版が競合になり、続きを送ってまた競合になったら、古いほうを自動で片付ける', async () => {
    const cloud = fakeCloud();
    const pc = device(cloud.remote(), 'pc');
    let during: (() => Promise<void>) | null = null;
    const base = cloud.remote();
    const hooked: Remote = {
      ...base,
      async push(a) {
        const res = await base.push(a);
        const f = during;
        during = null;
        if (f) await f();
        return res;
      },
    };
    const ipad = device(hooked, 'ipad');
    await pc.store.save(phrase('p1', at(1)));
    await pc.engine.syncNow();
    await ipad.engine.syncNow();
    await pc.store.save({ ...(await pc.store.get('p1'))!.phrase, title: 'PC', updatedAt: at(2) });
    await pc.engine.syncNow();

    // iPad：「A」を送っている間に、続けて「AB」まで打った
    const onIpad = (await ipad.store.get('p1'))!.phrase;
    await ipad.store.save({ ...onIpad, title: 'A', updatedAt: at(3) });
    during = async () => {
      await ipad.store.save({ ...(await ipad.store.get('p1'))!.phrase, title: 'AB', updatedAt: at(4) });
    };
    await ipad.engine.syncNow();

    const copies = [...cloud.conflicts.values()];
    expect(copies.map((c) => [c.title, c.resolved])).toEqual([
      ['A', true],
      ['AB', false],
    ]);
    expect(cloud.phrases.get('p1')!.title).toBe('PC');
    const local = await ipad.local.internals.db.conflicts.toArray();
    expect(local.filter((c) => !c.resolved).map((c) => (c.doc as { title: string }).title)).toEqual(['AB']);
    expect(local.every((c) => c.retireOp === undefined)).toBe(true);
    expect((await ipad.store.get('p1'))!.phrase.sync).toMatchObject({ conflict: true, dirty: false });
    expect(await ipad.store.status()).toEqual({ kind: 'conflict', count: 1 });
  });

  it('片付けの知らせが届かなくても、端末では片付けた印のまま。次の同期でクラウドにも届く', async () => {
    const cloud = fakeCloud();
    const pc = device(cloud.remote(), 'pc');
    let during: (() => Promise<void>) | null = null;
    let failResolve = true;
    const base = cloud.remote();
    const hooked: Remote = {
      ...base,
      async push(a) {
        const res = await base.push(a);
        const f = during;
        during = null;
        if (f) await f();
        return res;
      },
      async resolve(a) {
        if (failResolve) {
          const { RemoteError } = await import('../../../src/sync/remote');
          throw new RemoteError('unreachable', 'Failed to fetch');
        }
        return base.resolve(a);
      },
    };
    const ipad = device(hooked, 'ipad');
    await pc.store.save(phrase('p1', at(1)));
    await pc.engine.syncNow();
    await ipad.engine.syncNow();
    await pc.store.save({ ...(await pc.store.get('p1'))!.phrase, title: 'PC', updatedAt: at(2) });
    await pc.engine.syncNow();
    await ipad.store.save({ ...(await ipad.store.get('p1'))!.phrase, title: 'A', updatedAt: at(3) });
    during = async () => {
      await ipad.store.save({ ...(await ipad.store.get('p1'))!.phrase, title: 'AB', updatedAt: at(4) });
    };
    expect((await ipad.engine.syncNow()).ok).toBe(false);
    expect([...cloud.conflicts.values()].map((c) => [c.title, c.resolved])).toEqual([
      ['A', false],
      ['AB', false],
    ]);
    // 取り込みでクラウドの「片付いていない」が届いても、端末の印は消えない
    await ipad.engine.pull();
    const mid = await ipad.local.internals.db.conflicts.toArray();
    expect(mid.filter((c) => !c.resolved).map((c) => (c.doc as { title: string }).title)).toEqual(['AB']);
    failResolve = false;
    expect((await ipad.engine.syncNow()).ok).toBe(true);
    expect([...cloud.conflicts.values()].map((c) => [c.title, c.resolved])).toEqual([
      ['A', true],
      ['AB', false],
    ]);
    expect(cloud.resolves).toBe(1);
  });
});

describe('新しい版の知らせ（G1、設計§3.3の④）', () => {
  it('自分より新しい版のデータを取り込んだら、1回だけ知らせる', async () => {
    const cloud = fakeCloud();
    let told = 0;
    const old = device(cloud.remote(), 'old', { onNewer: () => told++ });
    await old.engine.syncNow();
    expect(told).toBe(0);
    for (const id of ['n1', 'n2']) {
      const { sync: _s, ...doc } = { ...phrase(id, at(1)), schema: SCHEMA + 1 };
      await cloud.remote().push({ op: 'op-' + id, id, baseRev: 0, doc, device: 'new' });
    }
    await old.engine.syncNow();
    expect(told).toBe(1);
  });
});

describe('送り直しの後に、待っている間の変更を取り戻す（437番で見つかった件）', () => {
  it('返事が届かない間に別の端末が直しても、同じ番号で送り直した後は最新の版になる', async () => {
    const cloud = fakeCloud();
    const pc = device(cloud.remote(), 'pc');
    const ipad = device(cloud.remote(), 'ipad');
    await ipad.store.save(phrase('p1', at(1)));
    cloud.loseNextAnswer = true;
    expect((await ipad.engine.syncNow()).ok).toBe(false); // クラウドは版1を保存したが、返事が届かない
    await pc.engine.syncNow();
    await pc.store.save({ ...(await pc.store.get('p1'))!.phrase, title: 'PCで直した', updatedAt: at(2) });
    await pc.engine.syncNow(); // 版2
    await ipad.engine.pull(); // 送りかけなので飛ばされる（取り込みは先へ進む）
    expect((await ipad.store.get('p1'))!.phrase.title).toBe('フレーズ p1');
    expect((await ipad.engine.syncNow()).ok).toBe(true); // 同じ番号で送り直す→「採用済み（版1）」
    const got = (await ipad.store.get('p1'))!.phrase;
    expect(got.title).toBe('PCで直した');
    expect(got.sync).toMatchObject({ rev: 2, dirty: false, pendingOp: null, conflict: false });
    expect(cloud.conflicts.size).toBe(0);
  });
});
