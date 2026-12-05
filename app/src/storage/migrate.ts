// 古い版の保存データを今の版（SCHEMA）に読み替える、ただ1つの入口（Phase 2設計§3.2）。
// 版ごとに1段（1→2、2→3…）を STEPS に書き、読み込むたびに順に通す。各版の見本は test/fixtures/stored/v1.json…。
// 自分より新しい版のデータは読み替えず、「新しい版」と返す（読むだけにする：§3.3の①）。
import { parseScore } from '../core/model/check';
import { progressionOf } from '../core/chord/progression';
import { Score } from '../core/model/score';
import { Phrase, SCHEMA, emptyMeta, newSyncInfo } from './types';

type Raw = Record<string, unknown>;

/** 版ごとの読み替え。キーは「この版から次の版へ」 */
const STEPS: Record<number, (r: Raw) => Raw> = {
  // 版1（Phase 1：id・title・score・createdAt・updatedAt だけ）→ 版2
  1: (r) => {
    const meta = emptyMeta();
    const s = Score.safeParse(r.score);
    if (s.success) meta.progression = progressionOf(s.data);
    // まだクラウドに送っていない＝送信待ち
    return { ...r, schema: 2, meta, deleted: false, sync: newSyncInfo() };
  },
};

export type MigrateResult =
  | { ok: true; phrase: Phrase; from: number }
  | { ok: false; kind: 'newer'; schema: number }
  | { ok: false; kind: 'broken'; problems: string[] };

/** 保存データの版。版1には schema の項目がない */
export function schemaOf(raw: unknown): number | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const v = (raw as Raw).schema;
  if (v === undefined) return 1;
  return typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : undefined;
}

export function migrate(raw: unknown): MigrateResult {
  const from = schemaOf(raw);
  if (from === undefined) return { ok: false, kind: 'broken', problems: ['保存データの形の版が分かりません'] };
  if (from > SCHEMA) return { ok: false, kind: 'newer', schema: from };
  let r = raw as Raw;
  for (let v = from; v < SCHEMA; v++) {
    const step = STEPS[v];
    if (!step) return { ok: false, kind: 'broken', problems: [`版${v}からの読み替えがありません`] };
    r = step(r);
  }
  // 形（Zod）と楽譜の約束（checkScore）の両方を確かめる
  const shape = Phrase.safeParse(r);
  if (!shape.success) return { ok: false, kind: 'broken', problems: shape.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`) };
  const score = parseScore(shape.data.score);
  if (!score.ok) return { ok: false, kind: 'broken', problems: score.problems.map((p) => p.message) };
  return { ok: true, phrase: { ...shape.data, score: score.score }, from };
}
