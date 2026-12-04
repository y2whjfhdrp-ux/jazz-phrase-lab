// note.enter（音・休符を入れる）。S2の最小版（上書きだけ）をA1で仕上げた。
// - 上書き：入れた区間にかかる音は削り、新しい音の後ろにはみ出した分は休符になる（POC-03・MuseScoreと同じ）。
//   楽譜の終わりを超えたら、最後の小節と同じ拍子の小節を足す。
// - 挿入：音符・休符の頭（か楽譜の終わり）にだけ入れられる。後ろの音を右へずらし、
//   最後の休みが伸びた分を受け止める。足りなければ小節を足す。コードの位置は動かさない（設計文書§8の5）。
// - どちらも通常16小節を超えるときは断る（AT-30）。
import type { Handler } from '../types';
import type { SoundingNote } from '../renotate';
import { TOO_MANY, draftOf, endOf, extendTo, finish, moved, noteEnd, overwriteRange, refuse, trimTail } from './a1-core';

export const enterNote: Handler<'note.enter'> = (score, cmd, ctx) => {
  const d = draftOf(score);
  const total = endOf(d.measures);
  const id = ctx.newId('n');
  const note: SoundingNote = { id, at: cmd.at, len: cmd.len, ...(cmd.pitch && { pitch: cmd.pitch }) };

  if (cmd.mode === 'overwrite') {
    const ms = extendTo(d.measures, noteEnd(note));
    if (!ms) return TOO_MANY;
    d.measures = ms;
    const notes = overwriteRange(d.notes, note, ctx);
    if (!Array.isArray(notes)) return notes;
    d.notes = notes;
    return finish(score, d, ctx, { kind: 'cursor', at: noteEnd(note) });
  }

  if (cmd.at !== total && !d.notes.some((n) => n.at === cmd.at))
    return refuse('position', '挿入は音符・休符の頭（か楽譜の終わり）で行います');
  const notes = d.notes.map((n) => (n.at >= cmd.at ? moved(n, cmd.len) : n));
  notes.push(note);
  notes.sort((a, b) => a.at - b.at);
  const over = noteEnd(notes[notes.length - 1]!) - total;
  if (over > 0) trimTail(notes, over);
  const ms = extendTo(d.measures, noteEnd(notes[notes.length - 1]!));
  if (!ms) return TOO_MANY;
  d.measures = ms;
  d.notes = notes;
  return finish(score, d, ctx, { kind: 'cursor', at: noteEnd(note) });
};
