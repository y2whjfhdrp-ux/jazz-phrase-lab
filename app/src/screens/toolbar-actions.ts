// E1 入力ツールバー・音の操作ボタンの中身。ボタンを押したら、編集コマンド（または楽譜を変えない操作）を1つ出す。
// 画面に頼らない形にしてあるので、ボタンごとの動きを単体テストで確かめられる。
// 「対象の音」の決め方はPCキーと同じ（選んでいる音、なければ直前に入れた音。input/keyboard.ts の targetIds）。
import type { Command } from '../core/edit/commands';
import type { Selection } from '../core/edit/types';
import type { Articulation, NoteEvent, Pitch, Score } from '../core/model/score';
import { enterCommand, targetIds, toggleDot } from '../input/keyboard';
import { nextSpelling, semitone, spellings } from '../input/pitch';
import type { InputAction, InputContext } from '../input/types';

const cmd = (c: Command | undefined): InputAction | undefined => (c ? { kind: 'command', command: c } : undefined);

/** 前打音を選んでいるときは、その主音を選んでいることにする（前打音を足した直後も奏法などが効くように） */
function owner(score: Score, id: string): string {
  return score.events.find((e) => e.graces?.some((g) => g.id === id))?.id ?? id;
}
function noteSelection(ctx: InputContext): Selection {
  const sel = ctx.selection();
  if (sel.kind !== 'items') return sel;
  const score = ctx.score();
  return { kind: 'items', ids: [...new Set(sel.ids.map((id) => owner(score, id)))] };
}

/** 対象の音（休符を含めるか選べる）。タイでつながった片は全部 */
function targets(ctx: InputContext, withRests = false): NoteEvent[] {
  const score = ctx.score();
  const ids = new Set(targetIds(score, noteSelection(ctx), withRests));
  return score.events.filter((e) => ids.has(e.id));
}

/** 選んでいる音が1つ（タイの片をまとめて1つ）だけならその頭の片 */
function singlePicked(score: Score, sel: Selection): NoteEvent | undefined {
  if (sel.kind !== 'items' || sel.ids.length !== 1) return undefined;
  return score.events.find((e) => e.id === sel.ids[0]);
}

/** 音価ボタン：音を1つ選んでいればその長さを変える。どちらでも次に入れる音価も変える */
export function durationActions(ctx: InputContext, len: number): InputAction[] {
  const out: InputAction[] = [{ kind: 'setDuration', len }];
  const note = singlePicked(ctx.score(), ctx.selection());
  if (note && !note.tuplet) out.push({ kind: 'command', command: { type: 'note.setLength', id: note.id, len, mode: ctx.mode() } });
  return out;
}

/** 付点ボタン：音を1つ選んでいればその音、なければ次に入れる音価に付点を付ける・外す */
export function dotActions(ctx: InputContext): InputAction[] {
  const note = singlePicked(ctx.score(), ctx.selection());
  const base = note && !note.tuplet ? soundingLen(ctx.score(), note) : ctx.duration();
  const len = toggleDot(base);
  if (len === base) return [];
  return durationActions(ctx, len);
}

/** タイでつながった片をまとめた長さ */
function soundingLen(score: Score, note: NoteEvent): number {
  const i = score.events.indexOf(note);
  let len = note.len;
  for (let j = i; score.events[j]?.tie?.start && score.events[j + 1]; j++) len += score.events[j + 1]!.len;
  return len;
}

/** 休符ボタン：カーソルならそこに休符を入れる。音を選んでいれば休符にする（上書きの削除と同じ） */
export function restAction(ctx: InputContext): InputAction | undefined {
  if (ctx.selection().kind === 'cursor') return cmd(enterCommand(ctx, null));
  const ids = targets(ctx).map((e) => e.id);
  return ids.length ? cmd({ type: 'note.delete', ids, mode: 'overwrite' }) : undefined;
}

/** 削除ボタン（Deleteキーと同じ） */
export function deleteAction(ctx: InputContext): InputAction | undefined {
  const ids = targets(ctx, true).map((e) => e.id);
  return ids.length ? cmd({ type: 'note.delete', ids, mode: ctx.mode() }) : undefined;
}

/** ▲▼：半音上げ下げ（↑↓キーと同じ。上は♯、下は♭で綴る） */
export function shiftAction(ctx: InputContext, dir: 1 | -1, by: 'semitone' | 'octave' = 'semitone'): InputAction | undefined {
  const ids = targets(ctx).map((e) => e.id);
  return ids.length ? cmd({ type: 'note.shift', ids, by, dir }) : undefined;
}

/** ♯♭♮：音名はそのままで、臨時記号だけ替える（G→G♯、B♭→B♮）。鳴る高さが変わる */
export function accidentalAction(ctx: InputContext, alter: -1 | 0 | 1): InputAction | undefined {
  const [note] = targets(ctx);
  if (!note?.pitch) return undefined;
  const pitch: Pitch = { ...note.pitch, alter };
  if (pitch.alter === note.pitch.alter) return undefined;
  return cmd({ type: 'note.setPitch', id: note.id, pitch });
}

/** 綴り替え（Jキーと同じ） */
export function respellAction(ctx: InputContext): InputAction | undefined {
  const [note] = targets(ctx);
  if (!note?.pitch) return undefined;
  return cmd({ type: 'note.respell', id: note.id, pitch: nextSpelling(note.pitch) });
}

/** タイ：対象の音（タイの片なら最後の片）から次の音へのタイを付ける・外す */
export function tieAction(ctx: InputContext): InputAction | undefined {
  const score = ctx.score();
  const sel = ctx.selection();
  if (sel.kind === 'items') {
    // 選んでいる音（の片）から次の音へ
    const [note] = targets(ctx);
    return note ? cmd({ type: 'tie.toggle', id: note.id }) : undefined;
  }
  // 入力中：直前に入れた音と、その1つ前の音をつなぐ（C・C・タイ で2つがつながる）
  const last = targets(ctx);
  if (!last.length) return undefined;
  const prev = score.events[score.events.indexOf(last[0]!) - 1];
  return prev?.pitch ? cmd({ type: 'tie.toggle', id: prev.id }) : undefined;
}

/**
 * 三連：
 * - カーソル：今の音価の3連（8分なら、4分の長さに8分3つ）をカーソルの位置に作る
 * - 音を1つ選んでいる：その音の長さを3つに分ける（4分なら8分3連）。連符の音なら連符をやめる
 */
export function tripletAction(ctx: InputContext): InputAction | undefined {
  const score = ctx.score();
  const sel = ctx.selection();
  if (sel.kind === 'cursor') {
    return cmd({ type: 'tuplet.make', at: sel.at, unit: ctx.duration(), actual: 3, normal: 2 });
  }
  const note = singlePicked(score, noteSelection(ctx));
  if (!note) return undefined;
  if (note.tuplet) return cmd({ type: 'tuplet.remove', group: note.tuplet.group });
  // 付点の音などは分けられない（連符の1つ分は付点のない長さ。断る理由は処理側が出す）
  return cmd({ type: 'tuplet.make', at: note.at, unit: note.len / 2, actual: 3, normal: 2 });
}

/** 奏法（アクセント・スタッカート・テヌート）を付ける・外す */
export function articAction(ctx: InputContext, artic: Articulation): InputAction | undefined {
  const sel = noteSelection(ctx);
  const ids = sel.kind === 'items' ? sel.ids : targets(ctx).slice(0, 1).map((e) => e.id);
  const notes = ctx.score().events.filter((e) => ids.includes(e.id) && e.pitch);
  return notes.length ? cmd({ type: 'artic.toggle', ids: notes.map((e) => e.id), artic }) : undefined;
}

/** 前打音を足す。高さは主音の半音下（ジャズでいちばん多い形）。綴りは主音と違う音名を優先 */
export function graceAddAction(ctx: InputContext): InputAction | undefined {
  const [note] = targets(ctx);
  if (!note?.pitch) return undefined;
  return cmd({ type: 'grace.add', id: note.id, pitch: halfStepBelow(note.pitch), slash: true });
}

export function halfStepBelow(p: Pitch): Pitch {
  const n = semitone(p) - 1;
  // 同じ高さの書き方を全部出すために、まず1つ作る（音名そのまま♭を1つ増やす。𝄫なら1つ下の音名）
  const ORDER = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;
  const want = ORDER[(ORDER.indexOf(p.step) + 6) % 7]!;
  const octave = p.step === 'C' ? p.octave - 1 : p.octave;
  const seed: Pitch =
    p.alter > -2 ? { ...p, alter: p.alter - 1 } : { step: want, octave, alter: n - semitone({ step: want, alter: 0, octave }) };
  const all = spellings(seed);
  // 主音のひとつ下の音名で書けるならそれ（E→D♯、C→B、A♭→G）、だめなら臨時記号の少ないもの
  return (
    all.find((c) => c.step === want && Math.abs(c.alter) <= 1) ??
    [...all].sort((a, b) => Math.abs(a.alter) - Math.abs(b.alter))[0] ??
    seed
  );
}

/** 前打音を外す（いちばん後ろの1つ） */
export function graceRemoveAction(ctx: InputContext): InputAction | undefined {
  const [note] = targets(ctx);
  const g = note?.graces?.at(-1);
  return g ? cmd({ type: 'grace.remove', graceId: g.id }) : undefined;
}

/**
 * スラー：2つ以上選んでいれば最初から最後まで。1つなら次の音まで。
 * すでに同じスラーがあれば外す
 */
export function slurAction(ctx: InputContext): InputAction | undefined {
  const score = ctx.score();
  const raw = ctx.selection();
  // 前打音を1つ選んでいれば、前打音から主音へ（ジャズでよく使う形）
  if (raw.kind === 'items' && raw.ids.length === 1 && owner(score, raw.ids[0]!) !== raw.ids[0]) {
    const [from, to] = [raw.ids[0]!, owner(score, raw.ids[0]!)];
    const exists = score.slurs.some((x) => x.from === from && x.to === to);
    return cmd({ type: exists ? 'slur.remove' : 'slur.add', from, to });
  }
  const sel = noteSelection(ctx);
  const ids = sel.kind === 'items' ? sel.ids : targets(ctx).slice(-1).map((e) => e.id);
  const picked = score.events.filter((e) => ids.includes(e.id));
  if (!picked.length) return undefined;
  const from = picked[0]!;
  let to = picked.at(-1)!;
  if (from === to) {
    // 次の音（タイの続きと休符は飛ばす）
    const i = score.events.indexOf(from);
    let j = i;
    while (score.events[j]?.tie?.start) j++;
    to = score.events.slice(j + 1).find((e) => e.pitch)!;
    if (!to) return undefined;
  }
  const exists = score.slurs.some((s) => s.from === from.id && s.to === to.id);
  return cmd({ type: exists ? 'slur.remove' : 'slur.add', from: from.id, to: to.id });
}
