// 同期の部品の乱数試験（Phase 2 G1。POC-10の run-sync.mjs を本番の同期の部品と本番のSQLに移したもの）。
// 2台（PC役・iPad役）が同じアカウントで、作る・直す・ゴミ箱・送る・取り込む・再起動・送っている最中に打ち続ける、
// を乱数で行う。その間、通信も乱数で失敗する：
//   down ：届かない（クラウドは何もしていない）
//   lost ：クラウドは保存したが、返事が届かない
//   pause：しばらく全部届かない（Supabaseの休止のまね）
// クラウドは手元のPostgreSQLに読み込んだ本番のSQL（supabase/schema.sql）。
// 直すたびに、そのフレーズのタグに一意の印を足す。最後に印が1つでも消えていたら、だれかが見ていない変更を上書きした。
// わざと壊した同期の部品4種を、どれも必ず見抜くことも確かめる（感度）。
//
// 使い方：DATABASE_URL=postgres://… npm run test:sync   （SYNC_SCENARIOS で通り数を変えられる。既定500）
import 'fake-indexeddb/auto';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import { createLocalStore, docOf } from '../../src/storage/local';
import { SyncInfo } from '../../src/storage/types';
import type { createSyncEngine as CreateEngine, SyncEngine } from '../../src/sync/engine';
import { classify, RemoteError, type CloudConflict, type CloudPhrase, type PushResult, type Remote } from '../../src/sync/remote';
import { phrase } from '../unit/storage/helpers';
// 手元のPostgreSQLでSupabaseをまねる道具（SQLの自動検証と共通）
import { freshDb, rpc } from '../sql/db.mjs';

const SCENARIOS = Number(process.env.SYNC_SCENARIOS ?? 500);
const MUTANT_SCENARIOS = Math.min(SCENARIOS, 60);
/** まれな流れでしか出ない壊れ方は、正しい部品と同じ通り数で確かめる */
const RARE: Record<string, boolean> = { 'no-refetch-after-replay': true };
const countFor = (name: string) => (RARE[name] ? SCENARIOS : MUTANT_SCENARIOS);
const STEPS = 28;
const here = __dirname;
const ENGINE_SRC = fs.readFileSync(path.join(here, '../../src/sync/engine.ts'), 'utf8');

// ---- わざと壊した同期の部品（よくある間違い） ----
function mustReplace(text: string, from: string, to: string) {
  if (!text.includes(from)) throw new Error(`壊した部品を作れません（文が見つからない）：${from}`);
  return text.split(from).join(to);
}
const VARIANTS: Record<string, (s: string) => string> = {
  correct: (s) => s,
  // 送信待ちの編集を、取り込みで上書きしてしまう
  'pull-overwrites-dirty': (s) => mustReplace(s, 'if (raw && s && (s.dirty || s.pendingOp)) continue;', 'if (false) continue;'),
  // 返事が届かなかったとき、新しい送信番号で送り直す（二重に送る）
  'new-op-on-retry': (s) => mustReplace(s, 'if (s.pendingOp) {', 'if (false) {'),
  // 送っている間に直した分まで「送った」ことにする
  'clean-after-send': (s) => mustReplace(s, "dirty: !same, from: 'me'", "dirty: false, from: 'me'"),
  // 打っている途中に送った古い競合の版を片付けない
  'no-retire': (s) => mustReplace(s, 'if (old) retire.add(old);', ''),
  // 同じ番号の送り直しで「採用済み」と返ったとき、その間のクラウドの変更を取り戻さない（437番で見つかった件）
  'no-refetch-after-replay': (s) => mustReplace(s, 'res.replay ? () => addRecheck(id) : undefined', 'undefined'),
};

async function loadEngine(name: string): Promise<typeof CreateEngine> {
  if (name === 'correct') return (await import('../../src/sync/engine')).createSyncEngine;
  const dir = path.join(here, '.tmp');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `engine-${name}.ts`);
  const src = VARIANTS[name]!(ENGINE_SRC).split("'../storage/").join("'../../../src/storage/").split("'./remote'").join("'../../../src/sync/remote'");
  fs.writeFileSync(file, src);
  return (await import(/* @vite-ignore */ file)).createSyncEngine;
}

// ---- 乱数（同じ種なら同じ流れ） ----
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- 本番のSQLにつなぐクラウド（通信の失敗を乱数で起こす） ----
type Net = { failRate: number; pauseLeft: number; r: () => number };
type Hist = Map<string, Map<number, Record<string, unknown>>>;

function sqlRemote(db: pg.Client, user: string, net: Net, hist: Hist, during: { f: (() => Promise<void>) | null }): Remote {
  const call = async <T,>(fn: string, args: Record<string, unknown>, after?: (data: T) => void): Promise<T> => {
    if (net.pauseLeft > 0) {
      net.pauseLeft--;
      throw new RemoteError('unreachable', 'Failed to fetch (休止のまね)');
    }
    const roll = net.r();
    if (roll < net.failRate / 2) throw new RemoteError('unreachable', 'Failed to fetch (届かない)');
    if (roll < net.failRate * 0.55 && net.failRate > 0) {
      net.pauseLeft = 1 + Math.floor(net.r() * 4);
      throw new RemoteError('unreachable', 'Failed to fetch (休止の始まり)');
    }
    const res = await rpc(db, user, fn, args);
    if (!res.ok) throw classify({ message: res.message, code: res.code }, 400);
    const data = res.data as T;
    after?.(data);
    if (roll < net.failRate) throw new RemoteError('unreachable', 'Failed to fetch (返事がなくなった)');
    return data;
  };
  return {
    async push(a) {
      const res = await call<PushResult>('jpl_push', { p_op_id: a.op, p_id: a.id, p_base_rev: a.baseRev, p_doc: a.doc, p_device: a.device }, (d) => {
        if (d.status === 'applied') {
          if (!hist.has(a.id)) hist.set(a.id, new Map());
          hist.get(a.id)!.set(d.rev, { ...structuredClone(a.doc), __device: a.device });
        }
      });
      // 送っている最中に、画面でさらに直した（返事を受け取る前）
      const f = during.f;
      during.f = null;
      if (f) await f();
      return res;
    },
    pull: (after, limit) => call('jpl_pull', { p_after: after, p_limit: limit, p_selftest: false }),
    get: (id) => call('jpl_get', { p_id: id }),
    resolve: (a) => call('jpl_resolve', { p_op_id: a.op, p_conflict_id: a.conflictId, p_keep: a.keep, p_base_rev: a.baseRev, p_device: a.device }),
    whoami: () => call('jpl_whoami', {}),
    selftestCleanup: () => call('jpl_selftest_cleanup', {}),
  };
}

// ---- 1通り ----
interface Device {
  name: string;
  dbName: string;
  store: ReturnType<typeof createLocalStore>;
  engine: SyncEngine;
  during: { f: (() => Promise<void>) | null };
}

let admin: pg.Client;
let dbSeq = 0;

async function newUser(): Promise<string> {
  const id = crypto.randomUUID();
  await admin.query(`insert into auth.users (id, email) values ($1, $2)`, [id, `${id}@example.test`]);
  await admin.query(`insert into jpl_private.allowed_users (user_id, note) values ($1, 'random')`, [id]);
  return id;
}

async function runScenario(createEngine: typeof CreateEngine, seed: number): Promise<string[]> {
  const r = rng(seed);
  const user = await newUser();
  const net: Net = { failRate: 0.25, pauseLeft: 0, r };
  const hist: Hist = new Map();
  const marks = new Set<string>();
  let markSeq = 0;
  const ids: string[] = [];
  const devices: Device[] = [];
  // フレーズのidも乱数の種から作る（同じ番号なら毎回同じ流れになり、落ちたときに再現できる）
  const seededId = () => {
    const h = Array.from({ length: 32 }, () => Math.floor(r() * 16).toString(16));
    h[12] = '4';
    h[16] = '8';
    const x = h.join('');
    return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
  };

  const open = (name: string, dbName = `rs-${++dbSeq}-${name}`): Device => {
    const store = createLocalStore(dbName, { legacy: null });
    const during = { f: null as (() => Promise<void>) | null };
    const engine = createEngine({
      local: store.internals,
      remote: sqlRemote(admin, user, net, hist, during),
      device: name,
      signedIn: async () => true,
      debounceMs: 1e9,
      retryMinMs: 1e9,
      pollMs: 0,
    });
    return { name, dbName, store, engine, during };
  };
  devices.push(open('pc'), open('ipad'));

  const editOnce = async (d: Device, id: string) => {
    const got = await d.store.get(id);
    if (!got || got.readOnly) return;
    const m = `m${seed}-${++markSeq}`;
    marks.add(m);
    const p = got.phrase;
    await d.store.save({ ...p, meta: { ...p.meta, tags: [...p.meta.tags, m] }, updatedAt: new Date(Date.UTC(2026, 11, 6, 0, 0, markSeq)).toISOString() });
  };
  const known = async (d: Device) => (await d.store.heads()).map((h) => h.id);

  for (let step = 0; step < STEPS; step++) {
    const d = devices[Math.floor(r() * 2)]!;
    const x = r();
    try {
      if (x < 0.12 || ids.length === 0) {
        const id = seededId();
        ids.push(id);
        const m = `m${seed}-${++markSeq}`;
        marks.add(m);
        const p = phrase(id, new Date(Date.UTC(2026, 11, 6, 0, 0, markSeq)).toISOString());
        await d.store.save({ ...p, meta: { ...p.meta, tags: [m] } });
      } else if (x < 0.42) {
        const mine = await known(d);
        if (mine.length) await editOnce(d, mine[Math.floor(r() * mine.length)]!);
      } else if (x < 0.47) {
        const mine = await known(d);
        if (mine.length) {
          const id = mine[Math.floor(r() * mine.length)]!;
          const h = (await d.store.heads()).find((y) => y.id === id)!;
          if (!h.readOnly) await (h.deleted ? d.store.restore(id) : d.store.trash(id));
        }
      } else if (x < 0.57) {
        // 送っている最中に、同じフレーズをさらに直す（打ち続ける）
        const mine = await known(d);
        if (mine.length) {
          const id = mine[Math.floor(r() * mine.length)]!;
          await editOnce(d, id);
          d.during.f = () => editOnce(d, id);
          await d.engine.syncNow();
          d.during.f = null;
        }
      } else if (x < 0.85) {
        await d.engine.syncNow();
      } else if (x < 0.92) {
        await d.engine.pull().catch(() => {});
      } else {
        // 再起動（タブを閉じて開き直す）：送りかけは端末のDBに残っている
        d.engine.stop();
        d.store.close();
        const again = open(d.name, d.dbName);
        devices[devices.indexOf(d)] = again;
      }
    } catch (e) {
      if (!(e instanceof RemoteError)) throw e;
    }
  }

  // 通信を直して、落ち着くまで同期する
  net.failRate = 0;
  net.pauseLeft = 0;
  for (let i = 0; i < 4; i++) for (const d of devices) await d.engine.syncNow();

  const problems: string[] = [];
  const pulled = await rpc(admin, user, 'jpl_pull', { p_after: 0, p_limit: 100000, p_selftest: false });
  if (!pulled.ok) throw new Error('クラウドを読めません：' + pulled.message);
  const cloud = pulled.data as { phrases: CloudPhrase[]; conflicts: CloudConflict[] };
  const tagsOf = (doc: Record<string, unknown>) => ((doc.meta as { tags?: string[] } | undefined)?.tags ?? []) as string[];
  const seen = new Set<string>();
  for (const p of cloud.phrases) tagsOf(p.doc).forEach((t) => seen.add(t));
  for (const c of cloud.conflicts) tagsOf(c.doc).forEach((t) => seen.add(t));
  const lost = [...marks].filter((m) => !seen.has(m));
  if (lost.length) problems.push(`印が消えた：${lost.join(',')}`);

  for (const d of devices) {
    const db = d.store.internals.db;
    if ((await db.outbox.count()) > 0) problems.push(`${d.name}：送りかけが残った`);
    for (const raw of await db.phrases.toArray()) {
      const s = SyncInfo.parse(raw.sync);
      if (s.dirty || s.pendingOp) problems.push(`${d.name}：${raw.id} が送信待ちのまま`);
      const row = cloud.phrases.find((p) => p.id === raw.id);
      if (!row) problems.push(`${d.name}：${raw.id} がクラウドにない`);
      else if (!s.conflict && JSON.stringify(tagsOf(docOf(raw)).sort()) !== JSON.stringify(tagsOf(row.doc).sort())) problems.push(`${d.name}：${raw.id} がクラウドと違う`);
    }
    for (const c of await db.conflicts.toArray()) if (typeof c.retireOp === 'string') problems.push(`${d.name}：片付けの知らせが残った`);
  }
  // 自分が送って採用された版と同じ中身の競合の版（二重送信）。
  // 別の端末がたまたま同じ変更をした（両方でゴミ箱に入れた等）ときは二重送信ではない（G2：その競合の版は自動で片付ける）
  for (const c of cloud.conflicts) {
    const applied = hist.get(c.phrase_id)?.get(c.server_rev);
    if (applied && applied.__device === c.device && JSON.stringify(tagsOf(applied).sort()) === JSON.stringify(tagsOf(c.doc).sort()) && applied.deleted === c.doc.deleted)
      problems.push(`二重送信：${c.phrase_id} の競合の版が採用済みの版と同じ`);
  }
  // 同じ端末・同じもとの版の、片付いていない競合の版が2つ以上（古い送りかけを片付けていない）
  const open2 = new Map<string, number>();
  for (const c of cloud.conflicts.filter((y) => !y.resolved)) {
    const k = `${c.phrase_id}/${c.device}/${c.base_rev}`;
    open2.set(k, (open2.get(k) ?? 0) + 1);
  }
  for (const [k, n2] of open2) if (n2 > 1) problems.push(`片付いていない古い競合の版：${k}（${n2}個）`);

  for (const d of devices) {
    d.engine.stop();
    d.store.close();
  }
  return problems;
}

async function runMany(name: string, count: number) {
  const createEngine = await loadEngine(name);
  // 部品ごとに新しいDB（フレーズのidは種から作るので、同じ種のidが前の部品の行とぶつからないように）
  await admin?.end();
  ({ db: admin } = await freshDb('jpl_random_sync'));
  const failed: { seed: number; problems: string[] }[] = [];
  for (let seed = 1; seed <= count; seed++) {
    const problems = await runScenario(createEngine, seed);
    if (problems.length) failed.push({ seed, problems });
  }
  return failed;
}

afterAll(async () => {
  await admin?.end();
  fs.rmSync(path.join(here, '.tmp'), { recursive: true, force: true });
});

describe('同期の乱数試験（2台・本番のSQL）', () => {
  it(`正しい同期の部品：${SCENARIOS}通りで、印が消えない・送り残しがない・端末とクラウドがそろう`, async () => {
    const failed = await runMany('correct', SCENARIOS);
    if (failed.length) console.log(JSON.stringify(failed.slice(0, 5), null, 1));
    expect(failed.length).toBe(0);
  }, 900_000);

  for (const name of Object.keys(VARIANTS).filter((v) => v !== 'correct')) {
    it(`壊した部品「${name}」を見抜く（${countFor(name)}通りのどれかで問題が出る）`, async () => {
      const failed = await runMany(name, countFor(name));
      console.log(`${name}：${failed.length}/${countFor(name)}通りで見抜いた。例：${failed[0]?.problems[0] ?? 'なし'}`);
      expect(failed.length).toBeGreaterThan(0);
    }, 600_000);
  }
});
