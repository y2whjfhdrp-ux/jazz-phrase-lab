// 連符を作る・やめる（tuplet.make・tuplet.remove）。
// 連符の音は分け直しの規則にかけず、正本の音符（fixed）のまま鳴る音の列に入れておく（renotate.tsの規則6）。
// 連符の中の1音の入れ直し・削除、連符を丸ごとずらす挿入・削除は a1-enter.ts・a1-notes.ts（a1-core.ts の道具）が扱う。
import type { NoteEvent } from '../../model/score';
import { NOTE_TYPES } from '../../model/tick';
import type { SoundingNote } from '../renotate';
import type { Handler } from '../types';
import { GRID, draftOf, finish, noteEnd, overwriteRange, refuse } from './a1-core';

/**
 * atから、unit×normal の長さを actual 個に等分した連符にする（8分3連は unit 480・actual 3・normal 2）。
 * その位置から始まる音があれば、その高さ（と前打音・奏法・ID）を1つ目に入れ、残りは休符。
 * 区間にかかっていた音は上書きと同じく削る。
 */
export const makeTuplet: Handler<'tuplet.make'> = (score, cmd, ctx) => {
  const total = cmd.unit * cmd.normal;
  const slot = total / cmd.actual;
  if (cmd.actual === cmd.normal) return refuse('tuplet-ratio', '連符の数と元の数が同じです');
  if (!Number.isInteger(slot)) return refuse('tuplet-length', 'この連符は細かすぎて作れません');
  const type = NOTE_TYPES.find(([, len]) => len === cmd.unit)?.[0];
  if (!type) return refuse('tuplet-length', '連符の1つ分は付点のない音符の長さにします');
  const d = draftOf(score);
  const m = d.measures.find((x) => x.at <= cmd.at && cmd.at < x.at + x.len);
  if (!m || cmd.at + total > m.at + m.len) return refuse('tuplet-bar', '連符は1つの小節の中に収めます');
  if (d.notes.some((n) => n.fixed && n.at < cmd.at + total && noteEnd(n) > cmd.at))
    return refuse('tuplet', '連符の中に連符は作れません（先に連符をやめてください）');
  if (cmd.at % GRID) return refuse('tuplet-length', '連符は64分音符の刻みの位置から作ります');

  const head = d.notes.find((n) => n.at === cmd.at && n.pitch);
  const notes = overwriteRange(d.notes, { id: '__tuplet', at: cmd.at, len: total }, ctx);
  if (!Array.isArray(notes)) return notes;
  const group = ctx.newId('t');
  const tuplet = { actual: cmd.actual, normal: cmd.normal, group, normalType: type };
  const slots: SoundingNote[] = Array.from({ length: cmd.actual }, (_, i) => {
    const id = i === 0 && head ? head.id : ctx.newId('n');
    const at = cmd.at + i * slot;
    const fixed: NoteEvent = { id, at, len: slot, type, tuplet, ...(i === 0 && head ? { pitch: head.pitch! } : { rest: true }) };
    if (i === 0 && head?.graces) fixed.graces = head.graces;
    if (i === 0 && head?.artic) fixed.artic = head.artic;
    return { id, at, len: slot, ...(fixed.pitch && { pitch: fixed.pitch }), fixed };
  });
  d.notes = [...notes.filter((n) => n.id !== '__tuplet'), ...slots];
  return finish(score, d, ctx, { kind: 'cursor', at: cmd.at });
};

/** 連符をやめる。連符の区間は1つの休みに戻る（中の音は消える） */
export const removeTuplet: Handler<'tuplet.remove'> = (score, cmd, ctx) => {
  const d = draftOf(score);
  const members = d.notes.filter((n) => n.fixed?.tuplet?.group === cmd.group);
  if (!members.length) return refuse('missing', 'その連符がありません');
  const at = members[0]!.at;
  const len = noteEnd(members[members.length - 1]!) - at;
  d.notes = [...d.notes.filter((n) => !members.includes(n)), { id: ctx.newId('n'), at, len }];
  return finish(score, d, ctx, { kind: 'cursor', at });
};
