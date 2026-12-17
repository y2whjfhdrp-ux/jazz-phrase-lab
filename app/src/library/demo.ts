// L1：一覧の速さを確かめるための試験データ（Phase 2設計§5.1、NFR-P02「5,000件で一覧2秒以内」）。
// URLに「?demo=5000」を付けて開くと、同期しない別の端末のDB（jpl-demo）に試験データを作って一覧を出す。
// 本人のDBにもクラウドにも入らない（2026-12-07 了解済みの判断点4）。中身を変えても、試験用のDBの中だけで終わる。
//   例：https://jpl-app.y2whjfhdrp.workers.dev/?demo=5000&perf
import { progressionOf } from '../core/chord/progression';
import { romanOf } from '../core/chord/roman';
import { apply } from '../core/edit/apply';
import type { Pitch, Score } from '../core/model/score';
import { createLocalStore, type Raw } from '../storage/local';
import { SCHEMA, emptyMeta, type Meta, type PhraseHead, type PhraseStore, type SyncInfo, type SyncState } from '../storage/types';
import { DEFAULT_NEW, buildScore } from './phrases';

/** 試験用のDBの名前（本人のDB jpl-user-<id> とは別） */
export const DEMO_DB = 'jpl-demo';
export const DEMO_MAX = 5000;

/** URLの ?demo=件数 を読む（#の後ろに書かれていても受け付ける）。なければ null */
export function demoCount(url: string): number | null {
  const m = /[?&]demo(?:=(\d+))?(?:&|#|$)/.exec(url);
  if (!m) return null;
  const n = m[1] === undefined ? DEMO_MAX : Number(m[1]);
  return Math.max(1, Math.min(DEMO_MAX, n));
}

/** 決まった順に出る乱数（毎回同じ試験データにする） */
function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const STEPS: Pitch['step'][] = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const CHORDS = [
  { step: 'D', alter: 0, kind: 'minor-seventh' },
  { step: 'G', alter: 0, kind: 'dominant' },
  { step: 'C', alter: 0, kind: 'major-seventh' },
  { step: 'B', alter: -1, kind: 'dominant' },
] as const;

/** 8分音符の並びとコードを入れた4小節の楽譜を作る（編集コマンドを通すので、楽譜の約束を守る） */
export function demoScore(seed: number): Score {
  const rnd = random(seed);
  let score = buildScore({ ...DEFAULT_NEW, fifths: Math.floor(rnd() * 5) - 2 });
  const run = (c: Parameters<typeof apply>[1]) => {
    const r = apply(score, c);
    if (r.ok) score = r.score;
  };
  let degree = Math.floor(rnd() * 7);
  for (let at = 0; at < 3840 * 4; at += 480) {
    // ときどき4分休符を入れる
    if (rnd() < 0.08) {
      at += 480;
      continue;
    }
    degree = Math.max(0, Math.min(13, degree + Math.floor(rnd() * 5) - 2));
    const pitch: Pitch = { step: STEPS[degree % 7]!, alter: rnd() < 0.1 ? -1 : 0, octave: 4 + Math.floor(degree / 7) };
    run({ type: 'note.enter', at, len: 480, pitch, mode: 'overwrite' });
  }
  for (let m = 0; m < 4; m++) {
    const c = CHORDS[(m + Math.floor(rnd() * 2)) % CHORDS.length]!;
    run({ type: 'chord.set', at: m * 3840, chord: { root: { step: c.step, alter: c.alter }, kind: c.kind } });
  }
  return score;
}

const PERFORMERS = ['Clifford Brown', 'J.J. Johnson', 'Curtis Fuller', 'Charlie Parker', 'Sonny Rollins', 'Kenny Dorham'];
/** L2：検索・絞り込みを試すためのタグ・スケール・技法 */
const TAGS = ['ビバップ', 'ii-V', 'ブルース', 'バラード', 'ラテン', '耳コピ', '練習中'];
const SCALES = ['ドリアン', 'オルタード', 'ビバップ・スケール', 'ブルース・スケール', 'ディミニッシュ'];
const TECHNIQUES = ['エンクロージャー', 'クロマチック・アプローチ', 'アルペジオ', 'ゴーストノート'];
/** 試験データの形が変わったら上げる（前に作った試験用のDBを作り直すため） */
const DEMO_VERSION = 3;
/** 試験データで使う楽譜の種類（全部を別々に作ると時間がかかるので、使い回す） */
export const TEMPLATES = 16;

/** 試験データの i 番目（0から）。いくつかは送信待ち・競合ありにして、行の表示も確かめられるようにする */
export function demoRaw(i: number, scores: Score[], now = Date.UTC(2026, 11, 7)): { raw: Raw; head: PhraseHead } {
  const id = `demo-${String(i).padStart(5, '0')}`;
  const t = new Date(now - i * 3_600_000).toISOString();
  const state: SyncState = i % 50 === 3 ? 'conflict' : i % 10 === 1 ? 'pending' : 'synced';
  const sync: SyncInfo = { rev: 1, dirty: state !== 'synced', pendingOp: null, conflict: state === 'conflict' };
  const score = scores[i % scores.length]!;
  const meta: Meta = {
    ...emptyMeta(),
    performer: PERFORMERS[i % PERFORMERS.length]!,
    tags: [TAGS[i % TAGS.length]!, ...(i % 3 === 0 ? [TAGS[(i + 3) % TAGS.length]!] : [])],
    scales: i % 2 === 0 ? [SCALES[i % SCALES.length]!] : [],
    techniques: i % 4 === 1 ? [TECHNIQUES[i % TECHNIQUES.length]!] : [],
    progression: progressionOf(score),
  };
  const title = `試験フレーズ ${i + 1}`;
  const raw: Raw = { id, schema: SCHEMA, title, meta, score, createdAt: t, updatedAt: t, deleted: false, sync };
  const head: PhraseHead = { id, schema: SCHEMA, title, meta, createdAt: t, updatedAt: t, deleted: false, sync: state, readOnly: false, roman: romanOf(score) };
  return { raw, head };
}

/** 試験用のDBを開き、件数が違えば作り直す。同期はつながない */
export function openDemoStore(count: number): PhraseStore {
  const local = createLocalStore(DEMO_DB, { legacy: null });
  const { db } = local.internals;
  const seeded = (async () => {
    await local.ready;
    if ((await db.meta.get('demoCount'))?.value === `${count}-v${DEMO_VERSION}`) return;
    const scores = Array.from({ length: TEMPLATES }, (_, k) => demoScore(k + 1));
    const rows = Array.from({ length: count }, (_, i) => demoRaw(i, scores));
    await db.transaction('rw', [db.phrases, db.heads, db.meta], async () => {
      await db.phrases.clear();
      await db.heads.clear();
      await db.phrases.bulkPut(rows.map((r) => r.raw));
      await db.heads.bulkPut(rows.map((r) => r.head));
      await db.meta.put({ key: 'demoCount', value: `${count}-v${DEMO_VERSION}` });
    });
  })();
  const wait = <A extends unknown[], R>(f: (...a: A) => Promise<R>) => async (...a: A) => {
    await seeded;
    return f(...a);
  };
  return {
    ...local,
    heads: wait(local.heads),
    get: wait(local.get),
    save: wait(local.save),
    trash: wait(local.trash),
    restore: wait(local.restore),
  };
}
