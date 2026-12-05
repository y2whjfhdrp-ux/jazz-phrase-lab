// 音の削除・音高・長さ（note.delete・note.setPitch・note.shift・note.setLength）。POC-03の remove・setPitch・setLength を移したもの。
// IDは、タイでつながった音のどの片のIDでもよい（つながった音全体が対象になる）。
import type { Pitch } from '../../model/score';
import type { SoundingNote } from '../renotate';
import type { Handler, Selection } from '../types';
import { inRange, octave, semitone } from './a1-pitch';
import {
  GRID, TOO_MANY, TUPLET, draftOf, endOf, extendTo, fillSlot, findNote, finish, moved, noteEnd, overwriteRange, refuse, trimTail,
} from './a1-core';

const MISSING = refuse('missing', '対象の音がありません');

/**
 * 音を消す。上書きモードは休符に置き換え、挿入モードは後ろを詰める（小節の数は減らさない）。
 * 連符の音：上書きモードは連符のままその1つ分を休符にし、挿入モードは連符の組ごと消して詰める。
 */
export const deleteNotes: Handler<'note.delete'> = (score, cmd, ctx) => {
  const d = draftOf(score);
  const targets = new Set<SoundingNote>();
  for (const id of cmd.ids) {
    const n = findNote(score, d.notes, id);
    if (!n) return MISSING;
    if (n.fixed && cmd.mode === 'insert') {
      const g = n.fixed.tuplet!.group;
      d.notes.filter((x) => x.fixed?.tuplet?.group === g).forEach((x) => targets.add(x));
    } else targets.add(n);
  }
  const first = Math.min(...[...targets].map((n) => n.at));
  if (cmd.mode === 'overwrite') {
    // 休符は新しいIDにする（消した音につながっていたスラーが休符に残らないように）
    d.notes = d.notes.map((n) =>
      !targets.has(n) ? n : n.fixed ? fillSlot(n, ctx.newId('n')) : { id: ctx.newId('n'), at: n.at, len: n.len },
    );
  } else {
    let notes = d.notes;
    for (const t of [...targets].sort((a, b) => b.at - a.at))
      notes = notes.filter((n) => n !== t).map((n) => (n.at > t.at ? moved(n, -t.len) : n));
    d.notes = notes;
  }
  return finish(score, d, ctx, { kind: 'cursor', at: first });
};

/** 音高を指定の音にする（休符なら音になる） */
export const setPitch: Handler<'note.setPitch'> = (score, cmd, ctx) => {
  const d = draftOf(score);
  const n = findNote(score, d.notes, cmd.id);
  if (!n) return MISSING;
  d.notes = d.notes.map((x) => (x === n ? withPitch(x, cmd.pitch) : x));
  return finish(score, d, ctx, { kind: 'items', ids: [n.id] });
};

/** 選んだ音をまとめて半音・オクターブ上げ下げする。休符は飛ばす */
export const shiftNotes: Handler<'note.shift'> = (score, cmd, ctx) => {
  const d = draftOf(score);
  const changed = new Map<SoundingNote, Pitch>();
  for (const id of cmd.ids) {
    const n = findNote(score, d.notes, id);
    if (!n) return MISSING;
    if (!n.pitch || changed.has(n)) continue;
    const p = cmd.by === 'octave' ? octave(n.pitch, cmd.dir) : semitone(n.pitch, cmd.dir);
    if (!inRange(p)) return refuse('pitch-range', 'これ以上は上げ下げできません');
    changed.set(n, p);
  }
  if (!changed.size) return refuse('missing', '上げ下げする音が選ばれていません（休符だけです）');
  d.notes = d.notes.map((x) => (changed.has(x) ? withPitch(x, changed.get(x)!) : x));
  return finish(score, d, ctx, { kind: 'items', ids: [...changed.keys()].map((n) => n.id) });
};

export function withPitch(n: SoundingNote, pitch: Pitch): SoundingNote {
  if (!n.fixed) return { ...n, pitch };
  // 連符の音は正本の片をそのまま使うので、片の音高も変える（臨時記号の見た目は描画が決め直す）
  const { rest: _r, measureRest: _m, acc: _a, ...fixed } = n.fixed;
  return { ...n, pitch, fixed: { ...fixed, pitch } };
}

/**
 * 長さを変える（音価・付点）。始まりの位置とIDは保つ。
 * 上書き：長くすると後ろの音を削り、短くすると空いた分は休符。
 * 挿入：後ろの音をずらす。長くしたぶんは最後の休みが受け止め、足りなければ小節を足す。
 */
export const setLength: Handler<'note.setLength'> = (score, cmd, ctx) => {
  const d = draftOf(score);
  const n = findNote(score, d.notes, cmd.id);
  if (!n) return MISSING;
  if (n.fixed) return TUPLET;
  if (cmd.len % GRID) return refuse('length', 'この長さは音符で書けません（連符の中だけで使える長さです）');
  const sel: Selection = { kind: 'items', ids: [n.id] };
  const grown: SoundingNote = { ...n, len: cmd.len };

  if (cmd.mode === 'overwrite') {
    if (cmd.len >= n.len) {
      const ms = extendTo(d.measures, noteEnd(grown));
      if (!ms) return TOO_MANY;
      const notes = overwriteRange(d.notes.filter((x) => x !== n), grown, ctx);
      if (!Array.isArray(notes)) return notes;
      d.measures = ms;
      d.notes = notes;
    } else {
      d.notes = d.notes.map((x) => (x === n ? grown : x));
      d.notes.push({ id: ctx.newId('n'), at: noteEnd(grown), len: n.len - cmd.len });
    }
    return finish(score, d, ctx, sel);
  }

  const delta = cmd.len - n.len;
  const total = endOf(d.measures);
  const notes = d.notes.map((x) => (x === n ? grown : x.at > n.at ? moved(x, delta) : x));
  const last = () => noteEnd(notes[notes.length - 1]!);
  if (last() > total) trimTail(notes, last() - total);
  const ms = extendTo(d.measures, Math.max(last(), noteEnd(grown)));
  if (!ms) return TOO_MANY;
  d.measures = ms;
  d.notes = notes;
  return finish(score, d, ctx, sel);
};
