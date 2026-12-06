// 競合の見比べで「どこが違うか」を求める（G2、2026-12-07 判断点②：違う小節を番号で示す。色は使わない）。
// 画面のない部分なので、単体テストで確かめる（test/unit/screens/conflict-diff.test.ts）。
import type { Score } from '../../core/model/score';
import type { Meta } from '../../storage/types';

/** 比べるときに無視する項目：音符・コードのid（同じ音でも端末ごとに違うidになる）、連符の組の名前 */
const IGNORE = new Set(['id', 'group']);
function stable(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return (
      '{' +
      Object.keys(o)
        .filter((k) => o[k] !== undefined && !IGNORE.has(k))
        .sort()
        .map((k) => JSON.stringify(k) + ':' + stable(o[k]))
        .join(',') +
      '}'
    );
  }
  return JSON.stringify(v);
}

/** 小節の呼び名：弱起は「弱起」、ほかは1から（弱起は数えない） */
export function measureLabel(score: Score, index: number): string {
  if (score.measures[0]?.pickup) return index === 0 ? '弱起' : String(index);
  return String(index + 1);
}

/** 1小節分の中身（拍子・長さ・調号・音符・コード）を、小節の頭からの位置で書いた文字列 */
function measureSig(score: Score, index: number): string {
  const m = score.measures[index]!;
  const end = m.at + m.len;
  const { at: _at, ...shape } = m;
  return stable({
    shape,
    keys: score.keys.filter((k) => k.measure === index).map(({ measure: _m, ...k }) => k),
    events: score.events.filter((e) => e.at < end && e.at + e.len > m.at).map((e) => ({ ...e, at: e.at - m.at })),
    chords: score.chords.filter((c) => c.at >= m.at && c.at < end).map((c) => ({ ...c, at: c.at - m.at })),
  });
}

/** 中身が違う小節の呼び名（a・bのどちらかにしかない小節も含む）。弱起の有無が違えば、並びがずれるので全部違うとみなす */
export function differentMeasures(a: Score, b: Score): string[] {
  const longer = a.measures.length >= b.measures.length ? a : b;
  const out: string[] = [];
  const shifted = !!a.measures[0]?.pickup !== !!b.measures[0]?.pickup;
  for (let i = 0; i < longer.measures.length; i++) {
    const same = !shifted && i < a.measures.length && i < b.measures.length && measureSig(a, i) === measureSig(b, i);
    if (!same) out.push(measureLabel(longer, i));
  }
  return out;
}

/** 名前・メタデータの違い（見出しと、両方の値を文字にしたもの） */
export interface FieldDiff {
  label: string;
  a: string;
  b: string;
}

const META_FIELDS: { key: keyof Meta; label: string }[] = [
  { key: 'performer', label: '演奏者' },
  { key: 'song', label: '出典曲' },
  { key: 'album', label: 'アルバム' },
  { key: 'scales', label: 'スケール' },
  { key: 'techniques', label: '技法' },
  { key: 'tags', label: 'タグ' },
  { key: 'references', label: '参考音源' },
];

const text = (v: unknown): string => {
  if (Array.isArray(v))
    return v.map((x) => (x && typeof x === 'object' && 'url' in x ? String((x as { url: unknown }).url) : String(x))).join('、') || '（なし）';
  return typeof v === 'string' && v !== '' ? v : '（なし）';
};

export interface Side {
  title: string;
  meta: Meta;
  deleted: boolean;
}

/** 名前・メタデータ・ゴミ箱の違い。コード進行は楽譜から作るので、小節の違いで分かる（ここには出さない） */
export function differentFields(a: Side, b: Side): FieldDiff[] {
  const out: FieldDiff[] = [];
  if (a.title !== b.title) out.push({ label: '名前', a: a.title, b: b.title });
  for (const { key, label } of META_FIELDS) {
    if (stable(a.meta[key]) !== stable(b.meta[key])) out.push({ label, a: text(a.meta[key]), b: text(b.meta[key]) });
  }
  if (a.deleted !== b.deleted) out.push({ label: 'ゴミ箱', a: a.deleted ? '入れた' : '入れていない', b: b.deleted ? '入れた' : '入れていない' });
  return out;
}
