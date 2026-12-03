// POC-10 automatic check of app/sync.js (spec 4.2, S1-S5 + sensitivity).
// Two simulated devices (PC, iPad) share one account. They edit, create, delete,
// sync, restart and settle conflicts at random, while the network fails at random:
//   down : the request never reaches the cloud
//   lost : the cloud did the work, but the answer never comes back
//   pause: everything fails for a while (like a paused Supabase project)
// The cloud is the real SQL (sql/schema.sql) on a local PostgreSQL.
// Each edit adds a unique mark to the phrase. If a mark disappears, somebody
// overwrote a change they had never seen.
//
// Usage: node test/run-sync.mjs [scenarios=500]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { freshDb, connect, as, rpc, root } from './db.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const SCENARIOS = Number(process.argv[2] || 500);
const SRC = fs.readFileSync(path.join(root, 'app', 'sync.js'), 'utf8');

function mustReplace(text, from, to) {
  if (!text.includes(from)) throw new Error(`broken variant: text not found: ${from}`);
  return text.split(from).join(to);
}
const VARIANTS = {
  correct: (s) => s,
  'blind-overwrite': (s) => mustReplace(s, 'opId: newId(), rev: rec.rev, base: rec.serverVersion,',
    'opId: newId(), rev: rec.rev, base: Math.max(rec.serverVersion, rec.cloudChangedVersion || 0),'),
  'new-op-on-retry': (s) => mustReplace(s, 'if (rec.pending) { pending = rec.pending; return; }', 'if (false) { return; }'),
  'pull-overwrites-dirty': (s) => mustReplace(s, 'if (rec && (rec.dirty || rec.pending)) {\n            rec.cloudChangedVersion', 'if (false) {\n            rec.cloudChangedVersion'),
  'clean-after-send': (s) => mustReplace(s, 'if (rec.rev === p.rev) rec.dirty = 0;                  // edited while sending? keep dirty', 'rec.dirty = 0;'),
};
const SCENARIOS_FOR = (name) => (name === 'correct' ? SCENARIOS : Math.min(SCENARIOS, 60));

async function loadVariant(name) {
  const dir = path.join(here, '.tmp');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `sync-${name}.mjs`);
  fs.writeFileSync(file, VARIANTS[name](SRC));
  return import(pathToFileURL(file).href + '?v=' + Date.now());
}

// Small seeded random generator (mulberry32) so a failure can be replayed.
function rng(seed) {
  let a = seed >>> 0;
  const f = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.pick = (arr) => arr[Math.floor(f() * arr.length)];
  return f;
}

// jsonb sorts object keys, so compare with sorted keys.
function stable(v) {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  return JSON.stringify(v);
}

function makeRemote(conn, mod, net, stats) {
  const { RemoteError } = mod;
  async function call(fn, args) {
    stats.calls++;
    const mode = net.mode(fn);
    if (mode === 'down') { stats.down++; throw new RemoteError('unreachable', 'down (simulated)'); }
    const r = await rpc(conn, 'O', fn, args);
    if (!r.ok) throw new RemoteError(r.code === '42501' ? 'denied' : 'server', r.message);
    if (fn === 'poc10_push' && r.data.status === 'applied') {
      stats.applied.push({ id: args.p_id, version: r.data.version, key: stable([args.p_title || '', args.p_body, !!args.p_deleted]) });
    }
    if (r.data && r.data.replay) stats.replays++;
    if (mode === 'lost') { stats.lost++; throw new RemoteError('unreachable', 'reply lost (simulated)'); }
    return r.data;
  }
  return {
    push: (a) => call('poc10_push', a),
    resolve: (a) => call('poc10_resolve', a),
    pull: (after, limit) => call('poc10_pull', { p_after: after, p_limit: limit }),
    fetchPhrase: async (id) => {
      stats.calls++;
      if (net.mode('fetch') === 'down') { stats.down++; throw new RemoteError('unreachable', 'down (simulated)'); }
      const r = await as(conn, 'O', 'select * from public.poc10_phrases where id = $1', [id]);
      if (!r.ok) throw new RemoteError('server', r.message);
      return r.rows[0] || null;
    },
  };
}

async function runScenario(seed, mod, admin, conns, out) {
  const R = rng(seed);
  const stats = { calls: 0, down: 0, lost: 0, replays: 0, applied: [], restarts: 0, resolves: 0, concurrentEdits: 0 };
  let pauseLeft = 0;
  let faultsOn = true;
  const net = {
    mode: () => {
      if (!faultsOn) return 'ok';
      if (pauseLeft > 0) return 'down';
      const x = R();
      return x < 0.15 ? 'down' : x < 0.30 ? 'lost' : 'ok';
    },
  };
  await admin.query('truncate public.poc10_phrases, public.poc10_conflicts, poc10_private.ops');

  const saved = new Set();       // marks the devices wrote to their own database
  const allowedLost = new Set(); // marks dropped by an explicit "adopt the conflict copy"
  let markNo = 0;
  const devices = ['pc', 'ipad'].map((name, i) => ({ name, conn: conns[i], dbName: `s${seed}-${name}-${Math.random().toString(36).slice(2)}` }));
  for (const d of devices) {
    d.db = mod.openLocal(Dexie, d.dbName, { dbVersion: 2 });
    d.sync = mod.createSync({ db: d.db, remote: makeRemote(d.conn, mod, net, stats), device: d.name });
  }
  const swallow = (p) => p.catch((e) => { if (!(e instanceof mod.RemoteError)) throw e; });

  async function doEdit(d) {
    const live = (await d.db.phrases.toArray()).filter((p) => !p.deleted);
    const mark = `${d.name}-${++markNo}`;
    if (!live.length || R() < 0.2) {
      const rec = await d.sync.create({ title: 't' + markNo, body: { marks: [mark] } });
      saved.add(mark);
      return rec;
    }
    const p = R.pick(live);
    const body = { marks: [...((p.body && p.body.marks) || []), mark] };
    const change = { body };
    if (R() < 0.3) change.title = 't' + markNo;
    if (R() < 0.08) change.deleted = true;
    await d.sync.edit(p.id, change);
    saved.add(mark);
  }

  const steps = 20 + Math.floor(R() * 30);
  for (let s = 0; s < steps; s++) {
    if (pauseLeft > 0) pauseLeft--;
    else if (R() < 0.04) pauseLeft = 3 + Math.floor(R() * 5);
    const d = R.pick(devices);
    const x = R();
    if (x < 0.40) {
      await doEdit(d);
    } else if (x < 0.60) {
      await d.sync.syncNow();
    } else if (x < 0.70) {
      // Only fetch other devices' changes (unsent edits here must stay).
      await swallow(d.sync.pull());
    } else if (x < 0.80) {
      // Edit while a sync is in flight on the same device.
      stats.concurrentEdits++;
      await Promise.all([d.sync.syncNow(), doEdit(d)]);
    } else if (x < 0.88) {
      // Both devices sync at the same time.
      await Promise.all(devices.map((e) => e.sync.syncNow()));
    } else if (x < 0.94) {
      // Restart: close the app and open it again (pending saves must survive).
      stats.restarts++;
      d.db.close();
      d.db = mod.openLocal(Dexie, d.dbName, { dbVersion: 2 });
      d.sync = mod.createSync({ db: d.db, remote: makeRemote(d.conn, mod, net, stats), device: d.name });
    } else {
      const open = await d.db.conflicts.where('resolved').equals(0).toArray();
      if (open.length) {
        const c = R.pick(open);
        const keep = R() < 0.5 ? 'current' : 'conflict';
        if (keep === 'conflict') {
          const rec = await d.db.phrases.get(c.phraseId);
          if (rec && !rec.dirty && !rec.pending) {
            const row = (await admin.query('select version, body from public.poc10_phrases where id = $1', [c.phraseId])).rows[0];
            if (row && row.version === rec.serverVersion) for (const m of row.body.marks || []) allowedLost.add(m);
          }
        }
        stats.resolves++;
        await swallow(d.sync.resolve(c.id, keep));
      }
    }
  }

  // Settle: network back, sync until nothing moves.
  faultsOn = false;
  pauseLeft = 0;
  for (let i = 0; i < 6; i++) for (const d of devices) await d.sync.syncNow();

  const problems = [];
  const server = (await admin.query('select id, title, body, deleted, version from public.poc10_phrases')).rows;
  const conflicts = (await admin.query('select id, phrase_id, title, body, deleted, server_version, resolved from public.poc10_conflicts')).rows;

  // S1: no saved mark is lost
  const kept = new Set();
  for (const r of [...server, ...conflicts]) for (const m of (r.body && r.body.marks) || []) kept.add(m);
  const lost = [...saved].filter((m) => !kept.has(m) && !allowedLost.has(m));
  if (lost.length) problems.push({ check: 'S1', lost: lost.slice(0, 10), count: lost.length });

  // S3: no duplicate rows; no conflict copy that is identical to what the cloud already applied
  if (new Set(server.map((r) => r.id)).size !== server.length) problems.push({ check: 'S3', what: 'duplicate id' });
  const appliedKey = new Map(stats.applied.map((a) => [`${a.id}@${a.version}`, a.key]));
  for (const c of conflicts) {
    const k = appliedKey.get(`${c.phrase_id}@${c.server_version}`);
    if (k && k === stable([c.title, c.body, !!c.deleted])) problems.push({ check: 'S3', what: 'self-conflict', conflict: c.id });
  }

  // S4/S5: both devices equal the cloud, nothing waiting
  for (const d of devices) {
    const local = await d.db.phrases.toArray();
    const waiting = local.filter((p) => p.dirty || p.pending).length;
    if (waiting) problems.push({ check: 'S4', device: d.name, what: 'still waiting', waiting });
    const byId = new Map(local.map((p) => [p.id, p]));
    for (const r of server) {
      const p = byId.get(r.id);
      if (!p) { problems.push({ check: 'S4', device: d.name, what: 'missing phrase', id: r.id }); continue; }
      if (p.serverVersion !== r.version || stable([p.title, p.body]) !== stable([r.title, r.body])) {
        problems.push({ check: 'S4', device: d.name, what: 'differs', id: r.id, local: p.serverVersion, cloud: r.version });
      }
      if (!!p.deleted !== !!r.deleted) problems.push({ check: 'S5', device: d.name, id: r.id });
    }
    if (local.length !== server.length) problems.push({ check: 'S4', device: d.name, what: 'extra local phrases', local: local.length, cloud: server.length });
    const lc = await d.db.conflicts.toArray();
    const openLocal = lc.filter((c) => !c.resolved).length;
    const openCloud = conflicts.filter((c) => !c.resolved).length;
    if (openLocal !== openCloud) problems.push({ check: 'S4', device: d.name, what: 'conflict list differs', openLocal, openCloud });
  }
  for (const d of devices) { d.db.close(); await Dexie.delete(d.dbName); }

  out.totals.marks += saved.size;
  out.totals.calls += stats.calls;
  out.totals.down += stats.down;
  out.totals.lost += stats.lost;
  out.totals.replays += stats.replays;
  out.totals.restarts += stats.restarts;
  out.totals.resolves += stats.resolves;
  out.totals.concurrentEdits += stats.concurrentEdits;
  out.totals.conflicts += conflicts.length;
  out.totals.phrases += server.length;
  return problems;
}

async function main() {
  const { db: admin, url } = await freshDb('poc10_sync');
  const conns = [await connect(url), await connect(url)];
  const report = { generatedAt: new Date().toISOString(), variants: {} };
  let allGood = true;
  for (const name of Object.keys(VARIANTS)) {
    const mod = await loadVariant(name);
    const n = SCENARIOS_FOR(name);
    const out = { totals: { marks: 0, calls: 0, down: 0, lost: 0, replays: 0, restarts: 0, resolves: 0, concurrentEdits: 0, conflicts: 0, phrases: 0 } };
    const failed = [];
    const byCheck = {};
    for (let seed = 1; seed <= n; seed++) {
      const problems = await runScenario(seed, mod, admin, conns, out);
      if (problems.length) {
        failed.push({ seed, problems: problems.slice(0, 3) });
        for (const p of problems) byCheck[p.check] = (byCheck[p.check] || 0) + 1;
      }
    }
    const verdict = name === 'correct' ? failed.length === 0 : failed.length > 0;
    if (!verdict) allGood = false;
    report.variants[name] = { scenarios: n, failedScenarios: failed.length, byCheck, verdict: verdict ? 'ok' : 'NG', totals: out.totals, examples: failed.slice(0, 3) };
    console.log(`${name.padEnd(22)} ${n - failed.length}/${n} scenarios clean` +
      (Object.keys(byCheck).length ? `  problems: ${JSON.stringify(byCheck)}` : '') + `  [${verdict ? 'ok' : 'NG'}]`);
    if (name === 'correct') {
      console.log('  totals', JSON.stringify(out.totals));
      if (failed.length) console.log('  first failure', JSON.stringify(failed[0]).slice(0, 800));
    }
  }
  await Promise.all(conns.map((c) => c.end()));
  await admin.end();
  fs.rmSync(path.join(here, '.tmp'), { recursive: true, force: true });
  report.overall = allGood ? 'pass' : 'fail';
  fs.mkdirSync(path.join(root, 'evidence'), { recursive: true });
  fs.writeFileSync(path.join(root, 'evidence', 'sync-auto.json'), JSON.stringify(report, null, 2) + '\n');
  console.log('overall:', report.overall);
  process.exit(allGood ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(2); });
