// 小節の追加・削除（measure.add・measure.delete）。POC-03の addBar・deleteBar を、途中への追加もできるように広げたもの。
// 小節を足す・消すと、後ろの音・コード・調号・分析用調性も一緒に動く。
import type { Measure } from '../../model/score';
import { MAX_NORMAL_MEASURES, measureLength } from '../../model/tick';
import type { SoundingNote } from '../renotate';
import type { Handler } from '../types';
import { TOO_MANY, draftOf, endOf, finish, moved, normalCount, noteEnd, refuse } from './a1-core';

/**
 * afterの次（-1なら曲頭）にcount小節足す。拍子は after の小節と同じ（曲頭なら1小節目と同じ）。
 * 新しい小節は全休符。調号などの区間は後ろへずれ、新しい小節には直前の区間が効く（曲頭なら曲頭の区間）。
 */
export const addMeasures: Handler<'measure.add'> = (score, cmd, ctx) => {
  const d = draftOf(score);
  if (cmd.after >= d.measures.length) return refuse('out-of-range', 'その小節はありません');
  if (cmd.after === -1 && d.measures[0]!.pickup) return refuse('pickup', '弱起の小節の前には小節を足せません');
  if (normalCount(d.measures) + cmd.count > MAX_NORMAL_MEASURES) return TOO_MANY;

  const idx = cmd.after + 1;
  const pos = idx < d.measures.length ? d.measures[idx]!.at : endOf(d.measures);
  const src = d.measures[Math.max(cmd.after, 0)]!;
  const added: Measure[] = [];
  for (let i = 0; i < cmd.count; i++) {
    const m: Measure = { at: pos + i * measureLength(src.time), len: measureLength(src.time), time: src.time };
    if (src.beams && !src.pickup) m.beams = src.beams;
    added.push(m);
  }
  const addLen = added.reduce((a, m) => a + m.len, 0);
  const ms = [...d.measures];
  // 最後の小節の後ろに足すときは、右端の線（終止線など）を新しい最後の小節へ移す
  const last = ms[ms.length - 1]!;
  if (idx === ms.length && last.barRight) {
    const { barRight, ...rest } = last;
    ms[ms.length - 1] = rest;
    added[added.length - 1]!.barRight = barRight;
  }
  d.measures = [...ms.slice(0, idx), ...added, ...ms.slice(idx).map((m) => ({ ...m, at: m.at + addLen }))];

  // 小節線posにかかる音は、そこで2つに分ける（間に空の小節が入るのでタイは切れる）
  const notes: SoundingNote[] = [];
  for (const n of d.notes) {
    if (n.at < pos && noteEnd(n) > pos) {
      notes.push({ ...n, len: pos - n.at });
      notes.push({ id: ctx.newId('n'), at: pos + addLen, len: noteEnd(n) - pos, ...(n.pitch && { pitch: n.pitch }) });
    } else notes.push(n.at >= pos ? moved(n, addLen) : n);
  }
  notes.push({ id: ctx.newId('n'), at: pos, len: addLen });
  d.notes = notes;
  d.chords = d.chords.map((c) => (c.at >= pos ? { ...c, at: c.at + addLen } : c));
  const shift = <T extends { measure: number }>(list: T[]) =>
    list.map((k) => (k.measure >= idx && !(idx === 0 && k.measure === 0) ? { ...k, measure: k.measure + cmd.count } : k));
  d.keys = shift(d.keys);
  d.analysisKeys = shift(d.analysisKeys);
  return finish(score, d, ctx, { kind: 'cursor', at: pos });
};

/**
 * index番目の小節を消す。中の音・コードは消え、またいでいた音は短くなり、後ろは前へ詰まる。
 * その小節から始まっていた調号などの区間は、次の小節に区間がなければ次の小節へ引き継ぐ。
 */
export const deleteMeasure: Handler<'measure.delete'> = (score, cmd, ctx) => {
  const d = draftOf(score);
  const b = d.measures[cmd.index];
  if (!b) return refuse('out-of-range', 'その小節はありません');
  if (!b.pickup && normalCount(d.measures) <= 1) return refuse('last-measure', '最後の1小節は消せません');
  const start = b.at, end = b.at + b.len, cut = b.len;

  const notes: SoundingNote[] = [];
  for (const n of d.notes) {
    if (noteEnd(n) <= start) notes.push(n);
    else if (n.at >= end) notes.push(moved(n, -cut));
    else {
      const keep = Math.max(0, start - n.at) + Math.max(0, noteEnd(n) - end);
      if (keep) notes.push({ ...n, at: Math.min(n.at, start), len: keep });
    }
  }
  d.notes = notes;

  const ms = [...d.measures];
  const wasLast = cmd.index === ms.length - 1;
  ms.splice(cmd.index, 1);
  d.measures = ms.map((m, i) => (i >= cmd.index ? { ...m, at: m.at - cut } : m));
  if (wasLast && b.barRight) d.measures[d.measures.length - 1] = { ...d.measures[d.measures.length - 1]!, barRight: b.barRight };

  d.chords = d.chords.filter((c) => c.at < start || c.at >= end).map((c) => (c.at >= end ? { ...c, at: c.at - cut } : c));
  const shift = <T extends { measure: number }>(list: T[]) => {
    const out: T[] = [];
    for (const k of list) {
      const m = k.measure > cmd.index ? k.measure - 1 : k.measure;
      // 同じ小節に2つ重なったら、後ろの小節から来た（もともとそこに書かれていた）方を残す
      if (out.length && out[out.length - 1]!.measure === m) out[out.length - 1] = { ...k, measure: m };
      else out.push({ ...k, measure: m });
    }
    return out;
  };
  d.keys = shift(d.keys);
  d.analysisKeys = shift(d.analysisKeys);
  return finish(score, d, ctx, { kind: 'cursor', at: Math.min(start, endOf(d.measures)) });
};
