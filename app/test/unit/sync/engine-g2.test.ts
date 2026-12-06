// G2：競合の版の一覧と採用（PhraseStore の conflicts・resolve）。
// 2台（PC役・iPad役）を、それぞれ別の端末のDBと同じ偽のクラウドで動かす（engine.test.ts と同じ道具）。
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { createLocalStore } from '../../../src/storage/local';
import { RESOLVE_STALE, createSyncEngine } from '../../../src/sync/engine';
import { withSync } from '../../../src/sync/store';
import { phrase } from '../storage/helpers';
import { fakeCloud } from './fake-cloud';

let n = 0;
const opened: { close(): void }[] = [];
afterEach(() => {
  opened.splice(0).forEach((s) => s.close());
});

function device(cloud: ReturnType<typeof fakeCloud>, name: string) {
  const local = createLocalStore(`sync-g2-${++n}-${name}`, { legacy: null });
  opened.push(local);
  const engine = createSyncEngine({ local: local.internals, remote: cloud.remote(), device: name, signedIn: async () => true, debounceMs: 60_000, retryMinMs: 60_000, pollMs: 0 });
  opened.push({ close: () => engine.stop() });
  return { store: withSync(local, engine), engine, local };
}
const at = (m: number) => `2026-12-06T10:${String(m).padStart(2, '0')}:00.000Z`;

/** PCで作って両方に配り、両方で名前を変えて、PC→iPadの順に送る（iPadの分が競合の版になる） */
async function conflicted() {
  const cloud = fakeCloud();
  const pc = device(cloud, 'PC');
  const ipad = device(cloud, 'iPad');
  await pc.store.save(phrase('p1', at(1)));
  await pc.engine.syncNow();
  await ipad.engine.syncNow();
  const a = (await pc.store.get('p1'))!.phrase;
  const b = (await ipad.store.get('p1'))!.phrase;
  await pc.store.save({ ...a, title: 'PCで直した', updatedAt: at(2) });
  await ipad.store.save({ ...b, title: 'iPadで直した', updatedAt: at(3) });
  await pc.engine.syncNow();
  await ipad.engine.syncNow();
  await pc.engine.syncNow();
  return { cloud, pc, ipad };
}

describe('競合の版と採用（G2）', () => {
  it('競合の版は両方の端末で読める。日時・端末名つき。今の版には作った端末の名前', async () => {
    const { pc, ipad } = await conflicted();
    for (const d of [pc, ipad]) {
      const cur = (await d.store.get('p1'))!.phrase;
      expect(cur.title).toBe('PCで直した');
      expect(cur.sync).toMatchObject({ conflict: true, dirty: false, rev: 2, by: 'PC' });
      const vs = await d.store.conflicts('p1');
      expect(vs).toHaveLength(1);
      expect(vs[0]).toMatchObject({ title: 'iPadで直した', device: 'iPad', baseRev: 1, serverRev: 2, deleted: false });
      expect(vs[0]!.savedAt).toMatch(/^\d{4}-/);
      expect(vs[0]!.score.measures.length).toBeGreaterThan(0);
    }
  });

  it('「いまの版を残す」：両方の端末で競合が消え、中身はそのまま。競合の版はクラウドに残る', async () => {
    const { cloud, pc, ipad } = await conflicted();
    const [v] = await ipad.store.conflicts('p1');
    await ipad.store.resolve(v!.conflictId, 'current', 2);
    expect(await ipad.store.conflicts('p1')).toEqual([]);
    expect((await ipad.store.get('p1'))!.phrase).toMatchObject({ title: 'PCで直した', sync: { conflict: false } });
    await pc.engine.syncNow();
    expect((await pc.store.get('p1'))!.phrase.sync.conflict).toBe(false);
    expect(await pc.store.status()).toEqual({ kind: 'synced' });
    expect(cloud.conflicts.get(v!.conflictId)).toMatchObject({ resolved: true, resolution: 'current', title: 'iPadで直した' });
  });

  it('「競合の版を残す」：選んだ版が今の版になり、もう一方の端末にも届く', async () => {
    const { cloud, pc, ipad } = await conflicted();
    const [v] = await pc.store.conflicts('p1');
    await pc.store.resolve(v!.conflictId, 'other', 2);
    expect((await pc.store.get('p1'))!.phrase).toMatchObject({ title: 'iPadで直した', sync: { conflict: false, rev: 3, dirty: false } });
    expect(cloud.phrases.get('p1')).toMatchObject({ title: 'iPadで直した', rev: 3 });
    await ipad.engine.syncNow();
    expect((await ipad.store.get('p1'))!.phrase).toMatchObject({ title: 'iPadで直した', sync: { conflict: false, rev: 3 } });
    expect(await ipad.store.conflicts('p1')).toEqual([]);
  });

  it('オフラインでは選べない（理由つきで断り、何も変えない）', async () => {
    const { cloud, pc } = await conflicted();
    const [v] = await pc.store.conflicts('p1');
    cloud.offline = true;
    await expect(pc.store.resolve(v!.conflictId, 'other', 2)).rejects.toThrow('通信がつながっていないので、今は選べません（オフライン）');
    cloud.offline = false;
    expect(await pc.store.conflicts('p1')).toHaveLength(1);
    expect(cloud.phrases.get('p1')!.title).toBe('PCで直した');
  });

  it('見ている間に今の版が変わっていたら断る（見比べ直してもらう）', async () => {
    const { cloud, pc, ipad } = await conflicted();
    const [v] = await pc.store.conflicts('p1');
    // iPadが今の版をさらに直した（rev 3）
    const cur = (await ipad.store.get('p1'))!.phrase;
    await ipad.store.save({ ...cur, title: 'iPadで今の版をさらに直した', updatedAt: at(4) });
    await ipad.engine.syncNow();
    await expect(pc.store.resolve(v!.conflictId, 'other', 2)).rejects.toThrow(RESOLVE_STALE);
    expect(cloud.phrases.get('p1')!.title).toBe('iPadで今の版をさらに直した');
    expect(await pc.store.conflicts('p1')).toHaveLength(1);
  });

  it('見比べている間に、この端末で今の版を直していたら：まず送り、今の版が変わったので断る', async () => {
    const { cloud, pc } = await conflicted();
    const [v] = await pc.store.conflicts('p1');
    const cur = (await pc.store.get('p1'))!.phrase;
    await pc.store.save({ ...cur, title: 'PCでまだ直している', updatedAt: at(5) });
    await expect(pc.store.resolve(v!.conflictId, 'other', 2)).rejects.toThrow(RESOLVE_STALE);
    // 直した分は先に届いている（消えない）
    expect(cloud.phrases.get('p1')).toMatchObject({ title: 'PCでまだ直している', rev: 3 });
    expect(await pc.store.conflicts('p1')).toHaveLength(1);
  });

  it('別の端末で先に選ばれていたら、何もせずに片付ける', async () => {
    const { pc, ipad } = await conflicted();
    const [v] = await pc.store.conflicts('p1');
    await ipad.store.resolve(v!.conflictId, 'current', 2);
    await pc.store.resolve(v!.conflictId, 'other', 2);
    expect((await pc.store.get('p1'))!.phrase).toMatchObject({ title: 'PCで直した', sync: { conflict: false } });
  });

  it('2台がたまたま同じ変更をした（両方でゴミ箱に入れた）：中身が同じ競合の版は自動で片付け、「競合あり」にしない', async () => {
    const cloud = fakeCloud();
    const pc = device(cloud, 'PC');
    const ipad = device(cloud, 'iPad');
    await pc.store.save(phrase('p1', at(1)));
    await pc.engine.syncNow();
    await ipad.engine.syncNow();
    await pc.store.trash('p1');
    await ipad.store.trash('p1');
    await pc.engine.syncNow();
    await ipad.engine.syncNow();
    await pc.engine.syncNow();
    for (const d of [pc, ipad]) {
      expect((await d.store.get('p1'))!.phrase).toMatchObject({ deleted: true, sync: { conflict: false, dirty: false } });
      expect(await d.store.conflicts('p1')).toEqual([]);
      expect(await d.store.status()).toEqual({ kind: 'synced' });
    }
    expect([...cloud.conflicts.values()].map((c) => [c.resolved, c.resolution])).toEqual([[true, 'current']]);
  });

  it('競合の版が2つあれば古い順。1つ選んでも、残りがあるうちは「競合あり」のまま', async () => {
    const cloud = fakeCloud();
    const ds = ['PC', 'iPad', 'Mac'].map((name) => device(cloud, name));
    await ds[0]!.store.save(phrase('p1', at(1)));
    for (const d of ds) await d.engine.syncNow();
    for (const [k, d] of ds.entries()) {
      const p = (await d.store.get('p1'))!.phrase;
      await d.store.save({ ...p, title: `${k}で直した`, updatedAt: at(2 + k) });
      await d.engine.syncNow();
      await new Promise((r) => setTimeout(r, 5));
    }
    const pc = ds[0]!;
    await pc.engine.syncNow();
    const vs = await pc.store.conflicts('p1');
    expect(vs.map((v) => v.device)).toEqual(['iPad', 'Mac']);
    await pc.store.resolve(vs[0]!.conflictId, 'current', 2);
    expect((await pc.store.get('p1'))!.phrase.sync.conflict).toBe(true);
    expect((await pc.store.conflicts('p1')).map((v) => v.device)).toEqual(['Mac']);
    await pc.store.resolve(vs[1]!.conflictId, 'other', 2);
    expect((await pc.store.get('p1'))!.phrase).toMatchObject({ title: '2で直した', sync: { conflict: false, rev: 3 } });
  });
});
