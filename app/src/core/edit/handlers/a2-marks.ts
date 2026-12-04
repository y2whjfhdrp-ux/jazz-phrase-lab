// 音に付ける印：前打音（grace.add・grace.remove）・奏法（artic.toggle）・スラー（slur.add・slur.remove）・綴り直し（note.respell）。
// どれも音の位置と長さは変えない。
import type { Articulation, GraceNote, NoteEvent, Score } from '../../model/score';
import type { SoundingNote } from '../renotate';
import type { Handler } from '../types';
import { midiOf } from './a1-pitch';
import { draftOf, findNote, finish, refuse } from './a1-core';
import { withPitch } from './a1-notes';

const MISSING = refuse('missing', '対象の音がありません');
const ARTIC_ORDER: readonly Articulation[] = ['accent', 'staccato', 'tenuto'];

/** 今の前打音・奏法（連符の音は正本の片が持っている） */
const marks = (n: SoundingNote) => n.fixed ?? n;

/** 鳴る音の前打音・奏法を変える（連符の音は正本の片も同じに変える） */
function withMarks(n: SoundingNote, graces: GraceNote[] | undefined, artic: Articulation[] | undefined): SoundingNote {
  const { graces: _g, artic: _a, ...rest } = n;
  const out: SoundingNote = { ...rest, ...(graces?.length && { graces }), ...(artic?.length && { artic }) };
  if (n.fixed) {
    const { graces: _fg, artic: _fa, ...f } = n.fixed;
    out.fixed = { ...f, ...(graces?.length && { graces }), ...(artic?.length && { artic }) } as NoteEvent;
  }
  return out;
}

/** 音の前に前打音を1つ足す。すでにあれば、その後ろ（主音の直前）に足す。小音符の8分で書く */
export const addGrace: Handler<'grace.add'> = (score, cmd, ctx) => {
  const d = draftOf(score);
  const n = findNote(score, d.notes, cmd.id);
  if (!n) return MISSING;
  if (!n.pitch) return refuse('rest', '休符には前打音を付けられません');
  const g: GraceNote = { id: ctx.newId('g'), pitch: cmd.pitch, type: 'eighth', ...(cmd.slash && { slash: true }) };
  d.notes = d.notes.map((x) => (x === n ? withMarks(n, [...(marks(n).graces ?? []), g], marks(n).artic) : x));
  return finish(score, d, ctx, { kind: 'items', ids: [g.id] });
};

/** 前打音を1つ消す（その前打音につながるスラーも外れる） */
export const removeGrace: Handler<'grace.remove'> = (score, cmd, ctx) => {
  const d = draftOf(score);
  const n = d.notes.find((x) => marks(x).graces?.some((g) => g.id === cmd.graceId));
  if (!n) return refuse('missing', 'その前打音がありません');
  d.notes = d.notes.map((x) => (x === n ? withMarks(n, marks(n).graces!.filter((g) => g.id !== cmd.graceId), marks(n).artic) : x));
  return finish(score, d, ctx, { kind: 'items', ids: [n.id] });
};

/** 奏法を付ける・外す。選んだ音が全部その奏法を持っていれば外し、そうでなければ全部に付ける（休符は飛ばす） */
export const toggleArtic: Handler<'artic.toggle'> = (score, cmd, ctx) => {
  const d = draftOf(score);
  const targets = new Set<SoundingNote>();
  for (const id of cmd.ids) {
    const n = findNote(score, d.notes, id);
    if (!n) return MISSING;
    if (n.pitch) targets.add(n);
  }
  if (!targets.size) return refuse('rest', '休符には奏法を付けられません');
  const off = [...targets].every((n) => marks(n).artic?.includes(cmd.artic));
  d.notes = d.notes.map((n) => {
    if (!targets.has(n)) return n;
    const set = new Set(marks(n).artic ?? []);
    if (off) set.delete(cmd.artic);
    else set.add(cmd.artic);
    return withMarks(n, marks(n).graces, ARTIC_ORDER.filter((a) => set.has(a)));
  });
  return finish(score, d, ctx, { kind: 'items', ids: [...targets].map((n) => n.id) });
};

/** 音符・前打音の並び順（スラーの向きを決める） */
function order(score: Score): Map<string, number> {
  const out = new Map<string, number>();
  let k = 0;
  for (const e of score.events) {
    for (const g of e.graces ?? []) out.set(g.id, k++);
    out.set(e.id, k++);
  }
  return out;
}
const isRest = (score: Score, id: string) => !!score.events.find((e) => e.id === id)?.rest;

/** スラーを付ける。後ろから前に選んでも、前から後ろへのスラーにする。同じスラーは重ねない */
export const addSlur: Handler<'slur.add'> = (score, cmd) => {
  const ord = order(score);
  const a = ord.get(cmd.from), b = ord.get(cmd.to);
  if (a === undefined || b === undefined) return MISSING;
  if (a === b) return refuse('slur-same', 'スラーは2つの違う音の間に付けます');
  if (isRest(score, cmd.from) || isRest(score, cmd.to)) return refuse('rest', 'スラーの端に休符は選べません');
  const [from, to] = a < b ? [cmd.from, cmd.to] : [cmd.to, cmd.from];
  const sel = { kind: 'items' as const, ids: [from, to] };
  if (score.slurs.some((s) => s.from === from && s.to === to)) return { ok: true, score, selection: sel };
  const slurs = [...score.slurs, { from, to }].sort((x, y) => ord.get(x.from)! - ord.get(y.from)! || ord.get(x.to)! - ord.get(y.to)!);
  return { ok: true, score: { ...score, slurs }, selection: sel };
};

/** スラーを外す（向きはどちらで選んでもよい） */
export const removeSlur: Handler<'slur.remove'> = (score, cmd) => {
  const hit = (s: { from: string; to: string }) =>
    (s.from === cmd.from && s.to === cmd.to) || (s.from === cmd.to && s.to === cmd.from);
  if (!score.slurs.some(hit)) return refuse('missing', 'そのスラーがありません');
  return { ok: true, score: { ...score, slurs: score.slurs.filter((s) => !hit(s)) }, selection: { kind: 'items', ids: [cmd.from, cmd.to] } };
};

/** 綴りを変える（D♯4→E♭4）。鳴る高さが変わる指定は断る。タイでつながった音は全部の片が変わる */
export const respell: Handler<'note.respell'> = (score, cmd, ctx) => {
  const d = draftOf(score);
  const n = findNote(score, d.notes, cmd.id);
  if (!n) return MISSING;
  if (!n.pitch) return refuse('rest', '休符は綴りを変えられません');
  if (midiOf(n.pitch) !== midiOf(cmd.pitch)) return refuse('respell-pitch', '綴り直しでは鳴る高さを変えられません');
  d.notes = d.notes.map((x) => (x === n ? withPitch(n, cmd.pitch) : x));
  return finish(score, d, ctx, { kind: 'items', ids: [n.id] });
};
