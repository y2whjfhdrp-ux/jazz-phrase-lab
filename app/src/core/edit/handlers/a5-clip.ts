// 区間の削除・コピー・貼り付け（range.delete・clip.paste と、コピーの道具 copyClip）。
// コピーは楽譜を変えないのでコマンドにしない。state（state/editor.ts）が copyClip で中身を取り出して持つ。
//
// - 区間 [from, to) にかかる音は、区間の中の部分だけが対象（はみ出した部分は残る）。
// - 連符は組ごと扱う。組の一部だけにかかる区間は断る（a1-core.ts の TUPLET）。
// - コード：上書きは区間の中のコードも消す・貼る。挿入は今あるコードを動かさない（設計文書§8の5）。
// - 貼り付けたあとは、貼った区間を選んだ状態にする（MuseScoreと同じ）。
import type { NoteEvent } from '../../model/score';
import type { CommandOf } from '../commands';
import { toSounding, type SoundingNote } from '../renotate';
import type { EditContext, Handler } from '../types';
import {
  GRID, TOO_MANY, TUPLET, draftOf, endOf, extendTo, finish, insideTuplet, moved, noteEnd, overwriteRange, refuse, trimTail,
  tupletSpans,
} from './a1-core';
import type { Score } from '../../model/score';

/** コピーした中身（clip.paste の clip と同じ形） */
export type Clip = CommandOf<'clip.paste'>['clip'];
type Refusal = ReturnType<typeof refuse>;

const OUT = refuse('out-of-range', '区間が楽譜の外です');

/** 連符の組の一部だけが区間 [from, to) にかかっているか */
function cutsTuplet(notes: readonly SoundingNote[], from: number, to: number): boolean {
  return [...tupletSpans(notes).values()].some((s) => s.start < to && s.end > from && (s.start < from || s.end > to));
}

/** 区間 [from, to) の中身を取り出す。楽譜は変えない */
export function copyClip(score: Score, from: number, to: number): Clip | Refusal {
  const notes = toSounding(score.events);
  if (!(from >= 0 && from < to && to <= endOf(score.measures))) return OUT;
  if (cutsTuplet(notes, from, to)) return TUPLET;
  const groups = new Map<string, string>();
  const out: Clip['notes'] = [];
  for (const n of notes) {
    if (noteEnd(n) <= from || n.at >= to) continue;
    const s = Math.max(n.at, from), e = Math.min(noteEnd(n), to);
    const head = s === n.at;
    const src = n.fixed ?? n;
    const c: Clip['notes'][number] = { at: s - from, len: e - s, pitch: n.pitch ?? null };
    if (head && src.artic) c.artic = src.artic;
    if (head && src.graces) c.graces = src.graces.map(({ id: _id, ...g }) => g);
    if (n.fixed?.tuplet) {
      const { group, ...t } = n.fixed.tuplet;
      if (!groups.has(group)) groups.set(group, `g${groups.size + 1}`);
      c.tuplet = { ...t, group: groups.get(group)!, ...(n.fixed.type && { type: n.fixed.type }), ...(n.fixed.dots && { dots: n.fixed.dots }) };
    }
    out.push(c);
  }
  const chords = score.chords.filter((c) => c.at >= from && c.at < to).map(({ id: _id, ...c }) => ({ ...c, at: c.at - from }));
  return { len: to - from, notes: out, chords };
}

/** クリップの音を、位置atに置いた鳴る音の列にする（IDは新しく作る） */
function placeClip(clip: Clip, at: number, ctx: EditContext): SoundingNote[] | Refusal {
  const groups = new Map<string, string>();
  const out: SoundingNote[] = [];
  for (const c of clip.notes) {
    if (c.at + c.len > clip.len) return refuse('bad-clip', 'コピーした中身が壊れています');
    const id = ctx.newId('n');
    const pos = at + c.at;
    const graces = c.pitch && c.graces ? c.graces.map((g) => ({ ...g, id: ctx.newId('g') })) : undefined;
    const artic = c.pitch ? c.artic : undefined;
    if (c.tuplet) {
      const { group, type, dots, ...t } = c.tuplet;
      if (!groups.has(group)) groups.set(group, ctx.newId('t'));
      const fixed: NoteEvent = {
        id, at: pos, len: c.len,
        ...(c.pitch ? { pitch: c.pitch } : { rest: true as const }),
        ...(type && { type }), ...(dots && { dots }),
        tuplet: { ...t, group: groups.get(group)! },
        ...(graces && { graces }), ...(artic && { artic }),
      };
      out.push({ id, at: pos, len: c.len, ...(c.pitch && { pitch: c.pitch }), fixed });
      continue;
    }
    if (pos % GRID || c.len % GRID) return refuse('length', 'この位置には貼れません（64分音符の刻みからずれます）');
    out.push({ id, at: pos, len: c.len, ...(c.pitch && { pitch: c.pitch }), ...(artic && { artic }), ...(graces && { graces }) });
  }
  return out;
}

/** 区間 [from, to) を消す。上書き：休符にする（コードも消す）。挿入：後ろを詰める（コードは動かさない） */
export const deleteRange: Handler<'range.delete'> = (score, cmd, ctx) => {
  const d = draftOf(score);
  const { from, to } = cmd;
  if (!(from >= 0 && from < to && to <= endOf(d.measures))) return OUT;
  if (cutsTuplet(d.notes, from, to)) return TUPLET;

  if (cmd.mode === 'overwrite') {
    const notes = overwriteRange(d.notes, { id: ctx.newId('n'), at: from, len: to - from }, ctx);
    if (!Array.isArray(notes)) return notes;
    d.notes = notes;
    d.chords = d.chords.filter((c) => c.at < from || c.at >= to);
    return finish(score, d, ctx, { kind: 'cursor', at: from });
  }

  const gap = to - from;
  const out: SoundingNote[] = [];
  for (const n of d.notes) {
    const end = noteEnd(n);
    if (end <= from) out.push(n);
    else if (n.at >= to) out.push(moved(n, -gap));
    else if (n.fixed) continue; // 組ごと区間の中（cutsTuplet で確かめ済み）
    else {
      // 区間にかかる部分だけ短くする（頭は区間の前か、区間の頭へ寄せる）
      const cut = Math.min(end, to) - Math.max(n.at, from);
      if (n.len > cut) out.push({ ...n, at: Math.min(n.at, from), len: n.len - cut });
    }
  }
  d.notes = out;
  return finish(score, d, ctx, { kind: 'cursor', at: from });
};

/** コピーした中身を位置atに貼る。上書き：その区間を置き換える。挿入：後ろをずらす */
export const pasteClip: Handler<'clip.paste'> = (score, cmd, ctx) => {
  const d = draftOf(score);
  const { at, clip } = cmd;
  const total = endOf(d.measures);
  if (at > total) return OUT;
  const placed = placeClip(clip, at, ctx);
  if (!Array.isArray(placed)) return placed;
  const end = at + clip.len;
  const chords = clip.chords.map((c) => ({ ...c, at: at + c.at, id: ctx.newId('c') }));

  if (cmd.mode === 'overwrite') {
    const ms = extendTo(d.measures, end);
    if (!ms) return TOO_MANY;
    const base = overwriteRange(d.notes, { id: '__paste', at, len: clip.len }, ctx);
    if (!Array.isArray(base)) return base;
    d.measures = ms;
    d.notes = [...base.filter((n) => n.id !== '__paste'), ...placed];
    d.chords = [...d.chords.filter((c) => c.at < at || c.at >= end), ...chords];
    return finish(score, d, ctx, { kind: 'range', from: at, to: end });
  }

  if (insideTuplet(d.notes, at)) return refuse('position', '連符の途中には貼れません（連符の頭か外で貼ります）');
  if (at !== total && !d.notes.some((n) => n.at === at))
    return refuse('position', '挿入で貼るのは音符・休符の頭（か楽譜の終わり）です');
  const notes = [...d.notes.map((n) => (n.at >= at ? moved(n, clip.len) : n)), ...placed].sort((a, b) => a.at - b.at);
  const over = noteEnd(notes[notes.length - 1]!) - total;
  if (over > 0) trimTail(notes, over);
  const ms = extendTo(d.measures, Math.max(end, noteEnd(notes[notes.length - 1]!)));
  if (!ms) return TOO_MANY;
  d.measures = ms;
  d.notes = notes;
  // 今あるコードは動かさない。同じ位置に貼るコードがあれば、貼る方にする
  const taken = new Set(chords.map((c) => c.at));
  d.chords = [...d.chords.filter((c) => !taken.has(c.at)), ...chords];
  return finish(score, d, ctx, { kind: 'range', from: at, to: end });
};
