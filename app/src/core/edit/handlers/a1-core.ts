// A1の編集で共通に使う道具。
// 編集は「鳴る音の列」（タイでつながった片を1つにまとめたもの。POC-03の形）の上で行い、
// 最後に finish で記譜どおりの正本に戻す（設計文書§4.3）。
//
// 鳴る音の列の約束：曲頭から隙間も重なりもなく並ぶ（休符も1つの音として数える）。
import type { ChordEvent, KeySpan, AnalysisKeySpan, Measure, Score } from '../../model/score';
import { MAX_NORMAL_MEASURES, measureLength } from '../../model/tick';
import { renotate, toSounding, type SoundingNote } from '../renotate';
import type { ApplyResult, EditContext, Selection } from '../types';

/** 編集の途中の楽譜（鳴る音の列で持つ） */
export interface Draft {
  notes: SoundingNote[];
  measures: Measure[];
  chords: ChordEvent[];
  keys: KeySpan[];
  analysisKeys: AnalysisKeySpan[];
}

type Refusal = Extract<ApplyResult, { ok: false }>;
export const refuse = (code: string, message: string): Refusal => ({ ok: false, code, message });

export const TOO_MANY = refuse(
  'too-many-measures',
  `通常小節は${MAX_NORMAL_MEASURES}小節までです（弱起は別に数えます）。これ以上は長くできません`,
);
export const TUPLET = refuse('tuplet', '連符にかかる編集はまだできません（A2で作ります）');

export function draftOf(score: Score): Draft {
  return {
    notes: toSounding(score.events),
    measures: [...score.measures],
    chords: [...score.chords],
    keys: [...score.keys],
    analysisKeys: [...score.analysisKeys],
  };
}

export const endOf = (ms: readonly Measure[]) => {
  const last = ms[ms.length - 1]!;
  return last.at + last.len;
};
export const normalCount = (ms: readonly Measure[]) => ms.filter((m) => !m.pickup).length;
export const noteEnd = (n: { at: number; len: number }) => n.at + n.len;

/** 鳴る音を d だけずらす（連符の音は正本の片も一緒にずらす） */
export function moved(n: SoundingNote, d: number): SoundingNote {
  return { ...n, at: n.at + d, ...(n.fixed && { fixed: { ...n.fixed, at: n.fixed.at + d } }) };
}

/** 最後の小節と同じ拍子の小節を、endまで届くように後ろへ足す。16小節を超えるならnull */
export function extendTo(ms: Measure[], end: number): Measure[] | null {
  const out = [...ms];
  while (endOf(out) < end) {
    if (normalCount(out) >= MAX_NORMAL_MEASURES) return null;
    out.push(newMeasureAfter(out, out.length - 1, endOf(out)));
  }
  return out;
}

/**
 * index番目の小節をまねた新しい小節（位置at）。弱起ではなく、拍子の長さどおり。
 * 最後の小節に付いていた右端の線（終止線など）は、新しい最後の小節へ移す。
 */
export function newMeasureAfter(ms: Measure[], index: number, at: number): Measure {
  const src = ms[index]!;
  const m: Measure = { at, len: measureLength(src.time), time: src.time };
  if (src.beams && !src.pickup) m.beams = src.beams;
  if (index === ms.length - 1 && src.barRight) {
    const { barRight, ...rest } = src;
    ms[index] = rest;
    m.barRight = barRight;
  }
  return m;
}

/** 列の終わりの休符を、合わせてamountまで短くする（挿入で伸びた分を受け止める。POC-03） */
export function trimTail(notes: SoundingNote[], amount: number): void {
  let left = amount;
  while (left > 0 && notes.length) {
    const r = notes[notes.length - 1]!;
    if (r.pitch || r.fixed || r.graces) break;
    const cut = Math.min(r.len, left);
    left -= cut;
    if (cut === r.len) notes.pop();
    else notes[notes.length - 1] = { ...r, len: r.len - cut };
  }
}

/** 鳴る音の列から、ID（タイの2つ目以降の片のIDも可）の音を探す */
export function findNote(score: Score, notes: readonly SoundingNote[], id: string): SoundingNote | undefined {
  const direct = notes.find((n) => n.id === id);
  if (direct) return direct;
  const e = score.events.find((x) => x.id === id);
  return e && notes.find((n) => n.at <= e.at && e.at < noteEnd(n));
}

/** 位置at〜endに音（newNote）を上書きする。かかる音は削り、はみ出した後ろは休符にする（POC-03） */
export function overwriteRange(
  notes: readonly SoundingNote[],
  newNote: SoundingNote,
  ctx: EditContext,
): SoundingNote[] | Refusal {
  const at = newNote.at, end = noteEnd(newNote);
  const out: SoundingNote[] = [];
  for (const n of notes) {
    if (noteEnd(n) <= at || n.at >= end) {
      out.push(n);
      continue;
    }
    if (n.fixed) return TUPLET;
    if (n.at < at) out.push({ ...n, len: at - n.at });
    if (noteEnd(n) > end) out.push({ id: ctx.newId('n'), at: end, len: noteEnd(n) - end });
  }
  out.push(newNote);
  return out.sort((a, b) => a.at - b.at);
}

/**
 * 編集を終えて正本に戻す。
 * 1. 並べ替え、隙間と終わりの足りない分を休符で埋める
 * 2. 中身の変わった小節の中で、隣り合う休符を1つにまとめる（分け直しで拍ごとに書き直される）
 * 3. 連符がばらばらになっていないか確かめる
 * 4. 中身の変わった小節だけ分け直す（renotate）
 * 5. 消えた音につながるスラーを外し、曲の外に出たコード・区間を外す
 */
export function finish(score: Score, d: Draft, ctx: EditContext, selection: Selection): ApplyResult {
  const total = endOf(d.measures);
  let notes: SoundingNote[] = [];
  let pos = 0;
  for (const n of d.notes.filter((x) => x.len > 0).sort((a, b) => a.at - b.at)) {
    if (n.at < pos) throw new Error('音が重なっています（A1の処理の誤り）');
    if (n.at > pos) notes.push({ id: ctx.newId('n'), at: pos, len: n.at - pos });
    notes.push(n);
    pos = noteEnd(n);
  }
  if (pos > total) throw new Error('音が楽譜の終わりを超えています（A1の処理の誤り）');
  if (pos < total) notes.push({ id: ctx.newId('n'), at: pos, len: total - pos });

  notes = mergeRests(notes, dirtyMeasures(score, notes, d.measures));
  if (!tupletsIntact(notes, d.measures)) return TUPLET;

  const events = renotate(score, notes, d.measures, ctx);
  const next: Score = {
    ...score,
    measures: d.measures,
    events,
    chords: d.chords.filter((c) => c.at < total).sort((a, b) => a.at - b.at),
    keys: d.keys.filter((k) => k.measure < d.measures.length),
    analysisKeys: d.analysisKeys.filter((k) => k.measure < d.measures.length),
    slurs: [],
  };
  next.slurs = fixSlurs(score, next);
  return { ok: true, score: next, selection };
}

const key = (x: unknown) => JSON.stringify(x);
const inMeasure = (list: readonly SoundingNote[], m: Measure) => list.filter((n) => n.at < m.at + m.len && noteEnd(n) > m.at);

/** 編集の前と比べて、小節の設定か中身が変わった小節 */
function dirtyMeasures(score: Score, notes: readonly SoundingNote[], ms: readonly Measure[]): Measure[] {
  const was = toSounding(score.events);
  return ms.filter((m, i) => key(score.measures[i]) !== key(m) || key(inMeasure(was, m)) !== key(inMeasure(notes, m)));
}

/** dirtyの小節の中で隣り合う休符を1つにまとめる。小節をまたいではまとめない */
function mergeRests(list: SoundingNote[], dirty: readonly Measure[]): SoundingNote[] {
  const within = (n: SoundingNote) => dirty.find((m) => n.at >= m.at && noteEnd(n) <= m.at + m.len);
  const plainRest = (n: SoundingNote) => !n.pitch && !n.fixed && !n.graces;
  const out: SoundingNote[] = [];
  for (const n of list) {
    const prev = out[out.length - 1];
    const m = within(n);
    if (prev && m && within(prev) === m && plainRest(prev) && plainRest(n) && noteEnd(prev) === n.at)
      out[out.length - 1] = { ...prev, len: prev.len + n.len };
    else out.push(n);
  }
  return out;
}

/** 連符の音が、同じ組どうし隙間なく続き、1つの小節に収まっているか */
function tupletsIntact(notes: readonly SoundingNote[], ms: readonly Measure[]): boolean {
  const groups = new Map<string, { idx: number[]; measure: Set<number> }>();
  notes.forEach((n, i) => {
    const t = n.fixed?.tuplet;
    if (!t) return;
    const g = groups.get(t.group) ?? { idx: [], measure: new Set() };
    g.idx.push(i);
    const mi = ms.findIndex((m) => n.at >= m.at && noteEnd(n) <= m.at + m.len);
    g.measure.add(mi);
    groups.set(t.group, g);
  });
  for (const g of groups.values()) {
    if (g.measure.size !== 1 || g.measure.has(-1)) return false;
    if (g.idx.some((x, j) => j > 0 && x !== g.idx[j - 1]! + 1)) return false;
  }
  return true;
}

/**
 * スラーの両端のIDが新しい楽譜にあるか確かめる。
 * 分け直しで片のIDが変わったときは、その音（鳴る音）の最初の片へ付け替える。どちらにもなければ外す。
 */
function fixSlurs(before: Score, after: Score): Score['slurs'] {
  const order = new Map<string, number>();
  let k = 0;
  for (const e of after.events) {
    for (const g of e.graces ?? []) order.set(g.id, k++);
    order.set(e.id, k++);
  }
  const was = toSounding(before.events);
  const resolve = (id: string) => {
    if (order.has(id)) return id;
    const e = before.events.find((x) => x.id === id);
    const n = e && was.find((s) => s.at <= e.at && e.at < noteEnd(s));
    return n && order.has(n.id) ? n.id : undefined;
  };
  const out: Score['slurs'] = [];
  for (const s of before.slurs) {
    const from = resolve(s.from), to = resolve(s.to);
    if (from && to && order.get(from)! < order.get(to)!) out.push({ from, to });
  }
  return out;
}
