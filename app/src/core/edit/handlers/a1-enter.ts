// note.enter（音・休符を入れる）。S2の最小版（上書きだけ）をA1で仕上げた。
// - 上書き：入れた区間にかかる音は削り、新しい音の後ろにはみ出した分は休符になる（POC-03・MuseScoreと同じ）。
//   楽譜の終わりを超えたら、最後の小節と同じ拍子の小節を足す。
// - 挿入：音符・休符の頭（か楽譜の終わり）にだけ入れられる。後ろの音を右へずらし、
//   最後の休みが伸びた分を受け止める。足りなければ小節を足す。コードの位置は動かさない（設計文書§8の5）。
// - どちらも通常16小節を超えるときは断る（AT-30）。
// - 連符（A2）：連符の1つ分の頭に、その1つ分の長さか書かれた長さ（8分3連なら8分）で入れると、
//   連符のまま1つ分を入れ替える。挿入は連符の組の頭か外でだけでき、組は丸ごとずれる。
import type { Handler } from '../types';
import type { SoundingNote } from '../renotate';

import {
  GRID, TOO_MANY, TUPLET, draftOf, endOf, extendTo, finish, insideTuplet, moved, noteEnd, overwriteRange, refuse, trimTail, writtenLen,
} from './a1-core';

export const enterNote: Handler<'note.enter'> = (score, cmd, ctx) => {
  const d = draftOf(score);
  const total = endOf(d.measures);
  const id = ctx.newId('n');
  const slot =
    cmd.mode === 'overwrite'
      ? d.notes.find((n) => n.fixed && n.at === cmd.at && (n.len === cmd.len || writtenLen(n) === cmd.len))
      : undefined;
  const note: SoundingNote = { id, at: cmd.at, len: slot ? slot.len : cmd.len, ...(cmd.pitch && { pitch: cmd.pitch }) };
  // 連符の途中から始まる音（1つ分ちょうどの入れ直しではないもの）は入れられない
  if (!slot && insideTuplet(d.notes, cmd.at))
    return cmd.mode === 'insert' ? refuse('position', '連符の途中には挿入できません（連符の頭か外で挿入します）') : TUPLET;
  // 連符の外では、位置も長さも64分音符（60）の刻みにする（それ以外は音符で書けない。例：320は連符の中だけ）
  if (!slot && (cmd.at % GRID || cmd.len % GRID))
    return refuse('length', 'この長さ・位置には音符を書けません（連符の中だけで使える長さです）');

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
