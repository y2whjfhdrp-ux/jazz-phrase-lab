// 記譜どおりの正本の上で編集するための「見方の切り替え」（設計文書§4.3）。
//
//   正本（記譜どおり）──toSounding──▶ 鳴る音の列 ──（A1〜A5の編集）──▶ 鳴る音の列 ──renotate──▶ 新しい正本
//
// renotate は「中身が変わった小節だけ」を次の規則で書き直し、触っていない小節は元の書き方を残す。
//  1. 小節線で必ず分けてタイでつなぐ
//  2. 拍のまとまり（tick.tsのBEAT_GROUPS。4/4なら2拍＋2拍）の境目をまたぐ音は、境目で分ける。
//     ただし、まとまりの頭から始まる音は分けない（全音符、1・3拍目の2分音符、1拍目の付点2分など）。
//     まとまりの長さがそろわない拍子（5/4・7/4・7/8）では、まとまりの頭から始まり、
//     まとまりの境目か小節の終わりで終わる音だけを分けない（7/8の3つ目の8分からの付点4分は4分＋8分）。
//     また、4/4・3/4・2/4・2/2で、拍の頭から小節の終わりまで続く音は分けない
//     （4/4の2拍目からの付点2分。POC-04の譜例でMuseScoreがこう書いていたのに合わせた）
//  3. 細かい拍（x/8は8分、ほかは4分）より短い音が、その区切りをまたぐときは区切りで分ける
//  4. 残りは、1つの音符（付点は1つまで）で書ければそのまま、書けなければ長い順に分ける
//  5. 休符も同じ規則で分ける（タイはなし）。小節全体の休みは全休符1つ
//  6. 連符の音は分け直さない（そのまま残す。連符の編集はA2の handlers/a2-tuplet.ts）
import type { Measure, NoteEvent, Pitch, Score } from '../model/score';
import { BEAT_GROUPS, WRITABLE, measureLength, subBeat, writeAs } from '../model/tick';
import type { EditContext } from './types';

/** 鳴る音1つ（タイでつながった片をまとめたもの）。idは最初の片のid */
export interface SoundingNote {
  id: string;
  at: number;
  len: number;
  /** なければ休符 */
  pitch?: Pitch;
  artic?: NoteEvent['artic'];
  graces?: NoteEvent['graces'];
  /** 連符の音。分け直さずにそのまま正本に戻す */
  fixed?: NoteEvent;
  /** 前の連符の音からタイでつながっている（連符の音とはまとめないので、印で持つ。A2） */
  tieIn?: true;
  /** 次の連符の音へタイでつながっている */
  tieOut?: true;
}

const samePitch = (a?: Pitch, b?: Pitch) =>
  !!a && !!b && a.step === b.step && a.alter === b.alter && a.octave === b.octave;

/** 正本の音符の列 → 鳴る音の列（タイでつながった片を1つにまとめる） */
export function toSounding(events: readonly NoteEvent[]): SoundingNote[] {
  const out: SoundingNote[] = [];
  let open: SoundingNote | undefined;
  for (const e of events) {
    if (e.tuplet) {
      // 連符の音とはまとめない。前の音から連符の音へのタイは、前の音に印を付けて残す
      if (open) open.tieOut = true;
      out.push({ id: e.id, at: e.at, len: e.len, ...(e.pitch && { pitch: e.pitch }), fixed: e });
      open = undefined;
      continue;
    }
    if (open && e.tie?.stop && samePitch(open.pitch, e.pitch) && open.at + open.len === e.at) {
      open.len += e.len;
    } else {
      if (open) open.tieOut = true;
      open = { id: e.id, at: e.at, len: e.len };
      if (e.tie?.stop) open.tieIn = true;
      if (e.pitch) open.pitch = e.pitch;
      if (e.artic) open.artic = e.artic;
      if (e.graces) open.graces = e.graces;
      out.push(open);
    }
    if (!e.tie?.start) open = undefined;
  }
  return out;
}

/** 小節の中の、区切り（小節頭からのTick）の一覧。弱起は小節の後ろ側として数える */
function boundaries(m: Measure, sizes: readonly number[]): number[] {
  const shift = m.pickup ? measureLength(m.time) - m.len : 0;
  const out: number[] = [];
  let p = 0;
  for (const g of sizes) {
    p += g;
    const r = p - shift;
    if (r > 0 && r < m.len) out.push(r);
  }
  return out;
}

function subBeats(m: Measure): number[] {
  const step = subBeat(m.time);
  return boundaries(m, Array.from({ length: measureLength(m.time) / step }, () => step));
}

/** 小節の中の区間 [s, e)（小節頭からのTick）を、規則2〜4で書ける長さの列に分ける */
export function splitInMeasure(m: Measure, s: number, e: number): number[] {
  const sizes = m.beams ?? BEAT_GROUPS[m.time];
  const groups = boundaries(m, sizes);
  const even = sizes.every((g) => g === sizes[0]);
  const onGroup =
    ((s === 0 || groups.includes(s)) && (even || e === m.len || groups.includes(e))) ||
    (even && !m.time.endsWith('/8') && e === m.len && s % subBeat(m.time) === 0 && !m.pickup);
  const crossG = groups.find((b) => b > s && b < e);
  if (crossG !== undefined && !onGroup) return [...splitInMeasure(m, s, crossG), ...splitInMeasure(m, crossG, e)];
  const sub = subBeat(m.time);
  if (e - s < sub) {
    const beats = subBeats(m);
    const crossB = beats.find((b) => b > s && b < e);
    if (crossB !== undefined && !beats.includes(s) && s !== 0)
      return [...splitInMeasure(m, s, crossB), ...splitInMeasure(m, crossB, e)];
  }
  const out: number[] = [];
  let left = e - s;
  while (left > 0) {
    const w = WRITABLE.find((x) => x.len <= left);
    if (!w) throw new Error(`長さ${left}は音符で書けません`);
    out.push(w.len);
    left -= w.len;
  }
  return out;
}

/** 鳴る音の列 → 記譜どおりの音符の列（全部の小節を規則どおりに書く） */
export function notate(notes: readonly SoundingNote[], measures: readonly Measure[], ctx: EditContext): NoteEvent[] {
  const out: NoteEvent[] = [];
  for (const n of notes) {
    if (n.fixed) {
      out.push(n.fixed);
      continue;
    }
    const pieces: { at: number; len: number; m: Measure }[] = [];
    for (const m of measures) {
      const s = Math.max(n.at, m.at), e = Math.min(n.at + n.len, m.at + m.len);
      if (s >= e) continue;
      if (!n.pitch && s === m.at && e === m.at + m.len && !m.pickup) {
        pieces.push({ at: s, len: e - s, m });
        continue;
      }
      let p = s;
      for (const len of splitInMeasure(m, s - m.at, e - m.at)) {
        pieces.push({ at: p, len, m });
        p += len;
      }
    }
    pieces.forEach((pc, i) => {
      const ev: NoteEvent = { id: i === 0 ? n.id : ctx.newId('n'), at: pc.at, len: pc.len };
      const full = !n.pitch && pc.at === pc.m.at && pc.len === pc.m.len && !pc.m.pickup;
      if (full) {
        ev.rest = true;
        ev.measureRest = true;
      } else {
        const w = writeAs(pc.len)!;
        if (n.pitch) ev.pitch = n.pitch;
        else ev.rest = true;
        ev.type = w.type;
        if (w.dots) ev.dots = w.dots;
      }
      if (n.pitch) {
        const start = i < pieces.length - 1 || !!n.tieOut, stop = i > 0 || !!n.tieIn;
        if (start || stop) ev.tie = { start, stop };
      }
      if (i === 0 && n.artic) ev.artic = n.artic;
      if (i === 0 && n.graces) ev.graces = n.graces;
      out.push(ev);
    });
  }
  return out;
}

const measureKey = (m?: Measure) => JSON.stringify(m ?? null);
const noteKey = (n: SoundingNote) =>
  JSON.stringify([n.id, n.at, n.len, n.pitch ?? null, n.artic ?? null, n.graces ?? null, n.fixed ?? null, n.tieIn ?? null, n.tieOut ?? null]);

function inMeasure<T extends { at: number; len: number }>(list: readonly T[], m: Measure): T[] {
  return list.filter((x) => x.at < m.at + m.len && x.at + x.len > m.at);
}

/**
 * 編集後の鳴る音の列から新しい正本の音符の列を作る。
 * 小節の設定と、その小節にかかる鳴る音が編集前と同じ小節は、元の書き方（before.events）をそのまま残す。
 * after の小節（measures）は編集後のもの。
 */
export function renotate(
  before: Score,
  after: readonly SoundingNote[],
  measures: readonly Measure[],
  ctx: EditContext,
): NoteEvent[] {
  const was = toSounding(before.events);
  const written = notate(after, measures, ctx);
  const out: NoteEvent[] = [];
  measures.forEach((m, i) => {
    const old = before.measures[i];
    const same =
      measureKey(old) === measureKey(m) &&
      inMeasure(was, m).map(noteKey).join('\n') === inMeasure(after, m).map(noteKey).join('\n');
    const src = same ? before.events : written;
    out.push(...src.filter((e) => e.at >= m.at && e.at < m.at + m.len));
  });
  return out;
}
