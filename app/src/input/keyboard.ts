// PCキーの入力（C2）。MuseScore 4と同じ割り当て（設計文書§8の1）。
// キーを押したら、編集コマンド（または楽譜を変えない操作）を1つ出すだけ。中身の処理は core/edit（A1〜A5）。
//
//   A〜G        音を入れる（直前の音に近いオクターブ・調号の♯♭）。選んでいる音があればその音高に変える
//   0           休符
//   1〜7        音価（1＝64分、2＝32分、3＝16分、4＝8分、5＝4分、6＝2分、7＝全）
//   .           付点を付ける・外す
//   ↑ ↓         半音上げ下げ（上は♯、下は♭で綴る）
//   Ctrl＋↑ ↓   オクターブ上げ下げ
//   J           綴り替え（G♯ ⇄ A♭、G → F𝄪 → A𝄫 …）
//   Delete／Backspace  音を消す
//   ← →         カーソルを前・次の音へ
//   Shift＋← →  区間を選ぶ（音の境目ごとに広げる・縮める。A5）
//   Esc         選択をやめて入力カーソルに戻る
//   Ctrl＋Z     Undo   Ctrl＋Y／Ctrl＋Shift＋Z  Redo   Ctrl＋C  コピー   Ctrl＋V  貼り付け   Ctrl＋S  保存
//   （区間を選んでいるときの Delete は区間を消す。A5）
// （Macでは Ctrl の代わりに ⌘ も使える。↑↓・Delete・J の「対象」は、選んでいる音、なければ直前に入れた音）
import type { Command } from '../core/edit/commands';
import { extendBy } from '../core/edit/selection';
import type { Selection } from '../core/edit/types';
import type { NoteEvent, Score } from '../core/model/score';
import { WRITABLE } from '../core/model/tick';
import type { InputAction, InputContext, InputSource } from './types';
import { nextSpelling, pitchFromLetter, type Letter } from './pitch';

export const DURATION_KEYS: Record<string, number> = {
  '1': 60,
  '2': 120,
  '3': 240,
  '4': 480,
  '5': 960,
  '6': 1920,
  '7': 3840,
};

/** 今のカーソル位置に、音名の音（nullなら休符）を入れるコマンド */
export function enterCommand(ctx: InputContext, letter: Letter | null): Command | undefined {
  const sel = ctx.selection();
  if (sel.kind !== 'cursor') return undefined;
  const score = ctx.score();
  return {
    type: 'note.enter',
    at: sel.at,
    len: ctx.duration(),
    pitch: letter ? pitchFromLetter(score, sel.at, letter) : null,
    mode: ctx.mode(),
  };
}

/** 付点を付ける・外す（付けられない長さならそのまま） */
export function toggleDot(len: number): number {
  const w = WRITABLE.find((x) => x.len === len);
  if (w?.dots === 1) return (len * 2) / 3;
  if (w?.dots === 0 && WRITABLE.some((x) => x.len === len * 1.5)) return len * 1.5;
  return len;
}

/** カーソルの直前で終わる音（タイでつながった片は全部）。休符も含めるかを選べる */
function eventsBeforeCursor(score: Score, at: number, withRests: boolean): NoteEvent[] {
  const i = score.events.findIndex((e) => e.at + e.len === at);
  if (i < 0) return [];
  const last = score.events[i]!;
  if (last.rest && !withRests) return [];
  // タイの前の片へさかのぼる（小節をまたいだ音は2つ以上に分かれている）
  const chain = [last];
  for (let j = i; j > 0 && score.events[j]!.tie?.stop; j--) chain.unshift(score.events[j - 1]!);
  return chain;
}

/** ↑↓・Delete・Jの対象になる音のid。選んでいる音があればそれ、なければ直前に入れた音 */
export function targetIds(score: Score, sel: Selection, withRests = false): string[] {
  if (sel.kind === 'items') {
    const ids = new Set(sel.ids);
    return score.events.filter((e) => ids.has(e.id) && (withRests || !e.rest)).map((e) => e.id);
  }
  if (sel.kind === 'cursor') return eventsBeforeCursor(score, sel.at, withRests).map((e) => e.id);
  return [];
}

/** ← →：カーソルを前・次の音の頭へ */
export function moveCursor(score: Score, sel: Selection, dir: -1 | 1): Selection | undefined {
  const end = score.measures.reduce((t, m) => Math.max(t, m.at + m.len), 0);
  let at: number;
  if (sel.kind === 'cursor') at = sel.at;
  else if (sel.kind === 'range') at = dir < 0 ? sel.from : sel.to;
  else {
    const picked = score.events.filter((e) => sel.ids.includes(e.id));
    if (!picked.length) return undefined;
    // 選んだ音から：←はその音の頭、→はその音の終わり
    return { kind: 'cursor', at: dir < 0 ? picked[0]!.at : picked.at(-1)!.at + picked.at(-1)!.len };
  }
  const starts = score.events.map((e) => e.at);
  const next = dir < 0 ? Math.max(0, ...starts.filter((t) => t < at)) : Math.min(end, ...starts.filter((t) => t > at));
  return next === at ? undefined : { kind: 'cursor', at: next };
}

/** 1回のキー操作を、出すもの（なければ undefined）に変える。画面に頼らないのでテストしやすい */
export function keyAction(
  e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>,
  ctx: InputContext,
): InputAction | undefined {
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const score = ctx.score();
  const sel = ctx.selection();
  const command = (c: Command | undefined): InputAction | undefined => (c ? { kind: 'command', command: c } : undefined);

  if (e.altKey) return undefined;
  // 上下は Ctrl の有無でオクターブ／半音
  if (key === 'ArrowUp' || key === 'ArrowDown') {
    if (e.shiftKey) return undefined;
    const ids = targetIds(score, sel);
    if (!ids.length) return undefined;
    return command({ type: 'note.shift', ids, by: mod ? 'octave' : 'semitone', dir: key === 'ArrowUp' ? 1 : -1 });
  }
  if (mod) {
    if (key === 's' && !e.shiftKey) return { kind: 'save' };
    if (key === 'z') return { kind: e.shiftKey ? 'redo' : 'undo' };
    if (key === 'y' && !e.shiftKey) return { kind: 'redo' };
    if (key === 'c' && !e.shiftKey) return { kind: 'copy' };
    if (key === 'v' && !e.shiftKey) return { kind: 'paste' };
    return undefined;
  }
  // Shift＋←→：区間を選ぶ（A5）
  if (e.shiftKey && (key === 'ArrowLeft' || key === 'ArrowRight')) {
    const next = extendBy(score, sel, key === 'ArrowLeft' ? -1 : 1);
    return next && { kind: 'select', selection: next };
  }
  // Shift＋音名（MuseScoreでは和音に足す）は単旋律なので使わない
  if (e.shiftKey && key !== '.') return undefined;

  if (/^[a-g]$/.test(key)) {
    const letter = key.toUpperCase() as Letter;
    if (sel.kind === 'cursor') return command(enterCommand(ctx, letter));
    // 音（休符も）を選んでいるときは、その高さを変える
    const [id] = targetIds(score, sel, true);
    const note = score.events.find((ev) => ev.id === id);
    if (!note) return undefined;
    return command({ type: 'note.setPitch', id: note.id, pitch: pitchFromLetter(score, note.at, letter) });
  }
  if (key === '0') return command(enterCommand(ctx, null));
  if (key in DURATION_KEYS) return { kind: 'setDuration', len: DURATION_KEYS[key]! };
  if (key === '.') {
    const len = toggleDot(ctx.duration());
    return len === ctx.duration() ? undefined : { kind: 'setDuration', len };
  }
  if (key === 'j') {
    const [id] = targetIds(score, sel);
    const note = score.events.find((ev) => ev.id === id);
    if (!note?.pitch) return undefined;
    return command({ type: 'note.respell', id: note.id, pitch: nextSpelling(note.pitch) });
  }
  if (key === 'Delete' || key === 'Backspace') {
    if (sel.kind === 'range') return command({ type: 'range.delete', from: sel.from, to: sel.to, mode: ctx.mode() });
    const ids = targetIds(score, sel, true);
    return ids.length ? command({ type: 'note.delete', ids, mode: ctx.mode() }) : undefined;
  }
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    const next = moveCursor(score, sel, key === 'ArrowLeft' ? -1 : 1);
    return next && { kind: 'select', selection: next };
  }
  if (key === 'Escape' && sel.kind !== 'cursor') {
    const first = sel.kind === 'range' ? sel.from : score.events.find((ev) => sel.ids.includes(ev.id))?.at;
    return first === undefined ? undefined : { kind: 'select', selection: { kind: 'cursor', at: first } };
  }
  return undefined;
}

export const keyboardInput: InputSource = {
  start(target, ctx, emit) {
    const onKey = (e: KeyboardEvent) => {
      // 文字を打つ欄（フレーズ名など）の中では何もしない
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return;
      // 押しっぱなしの繰り返しは、↑↓←→だけ受ける（音が何十個も入らないように）
      if (e.repeat && !e.key.startsWith('Arrow')) return;
      const action = keyAction(e, ctx);
      if (!action) return;
      e.preventDefault();
      emit(action);
    };
    target.addEventListener('keydown', onKey);
    return () => target.removeEventListener('keydown', onKey);
  },
};
