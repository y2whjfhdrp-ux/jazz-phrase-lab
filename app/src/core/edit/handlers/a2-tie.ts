// タイの付け外し（tie.toggle）。MuseScoreのTキーと同じく、選んだ音から「次の音」へのタイを付ける・外す。
// 編集は鳴る音の列の上で行う：
// - 付ける：次の音が同じ高さで続いていれば、2つを1つの鳴る音にまとめる（書き方は分け直しの規則が決める）
// - 外す：つながった音を、選んだ片の終わりで2つに分ける
// 連符の音は鳴る音にまとめないので、連符の音が片方にあるときはタイの印（tie・tieIn・tieOut）で持つ。
import type { NoteEvent, Pitch } from '../../model/score';
import type { SoundingNote } from '../renotate';
import type { Handler } from '../types';
import { draftOf, finish, noteEnd, refuse } from './a1-core';

const samePitch = (a?: Pitch, b?: Pitch) =>
  !!a && !!b && a.step === b.step && a.alter === b.alter && a.octave === b.octave;

const withTie = (e: NoteEvent, side: 'start' | 'stop', on: boolean): NoteEvent => {
  const tie = { start: e.tie?.start ?? false, stop: e.tie?.stop ?? false, [side]: on };
  const { tie: _t, ...rest } = e;
  return tie.start || tie.stop ? { ...rest, tie } : rest;
};

export const toggleTie: Handler<'tie.toggle'> = (score, cmd, ctx) => {
  const e = score.events.find((x) => x.id === cmd.id);
  if (!e) return refuse('missing', '対象の音がありません');
  if (!e.pitch) return refuse('rest', '休符にはタイを付けられません');
  const d = draftOf(score);
  const i = d.notes.findIndex((n) => n.at <= e.at && e.at < noteEnd(n));
  const a = d.notes[i]!;
  const b = d.notes[i + 1];
  const pieceEnd = e.at + e.len;
  const sel = { kind: 'items' as const, ids: [cmd.id] };

  // 外す
  if (e.tie?.start) {
    if (!a.fixed && pieceEnd < noteEnd(a)) {
      // 鳴る音の途中の片：そこで2つに分ける。後ろは次の片のIDを引き継ぐ
      const next = score.events[score.events.indexOf(e) + 1]!;
      const { tieOut, ...front } = a;
      const back: SoundingNote = { id: next.id, at: pieceEnd, len: noteEnd(a) - pieceEnd, pitch: a.pitch!, ...(tieOut && { tieOut }) };
      d.notes.splice(i, 1, { ...front, len: pieceEnd - a.at }, back);
    } else {
      // 鳴る音の終わり：次の鳴る音（どちらかが連符の音）とのタイの印を外す
      d.notes[i] = a.fixed ? { ...a, fixed: withTie(a.fixed, 'start', false) } : (({ tieOut: _o, ...x }) => x)(a);
      if (b) d.notes[i + 1] = b.fixed ? { ...b, fixed: withTie(b.fixed, 'stop', false) } : (({ tieIn: _i, ...x }) => x)(b);
    }
    return finish(score, d, ctx, sel);
  }

  // 付ける
  if (!b || noteEnd(a) !== b.at) return refuse('no-next', 'タイでつなぐ次の音がありません');
  if (!samePitch(a.pitch, b.pitch)) return refuse('tie-pitch', 'タイは同じ高さの次の音にだけ付けられます');
  if (!a.fixed && !b.fixed) {
    if (b.graces) return refuse('tie-graces', '次の音に前打音があるので、タイでつなげません');
    // 次の音の奏法はまとめた音には残らない（タイの後ろの音には奏法を付けない書き方に合わせる）
    const merged: SoundingNote = { ...a, len: a.len + b.len };
    if (b.tieOut) merged.tieOut = true;
    else delete merged.tieOut;
    d.notes.splice(i, 2, merged);
  } else {
    d.notes[i] = a.fixed ? { ...a, fixed: withTie(a.fixed, 'start', true) } : { ...a, tieOut: true };
    d.notes[i + 1] = b.fixed ? { ...b, fixed: withTie(b.fixed, 'stop', true) } : { ...b, tieIn: true };
  }
  return finish(score, d, ctx, sel);
};
