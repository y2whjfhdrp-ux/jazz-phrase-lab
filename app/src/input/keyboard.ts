// PCキーの入力（S2の最小版）。MuseScore 4と同じ割り当て（設計文書§8の1）。C2でショートカット一式に広げる。
//   A〜G：音を入れる（直前の音に近いオクターブ・調号の♯♭）  0：休符
//   2〜7：音価（2＝32分、3＝16分、4＝8分、5＝4分、6＝2分、7＝全）  Ctrl/⌘＋S：保存
import type { Command } from '../core/edit/commands';
import type { InputAction, InputContext, InputSource } from './types';
import { pitchFromLetter, type Letter } from './pitch';

export const DURATION_KEYS: Record<string, number> = { '2': 120, '3': 240, '4': 480, '5': 960, '6': 1920, '7': 3840 };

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

export const keyboardInput: InputSource = {
  start(target, ctx, emit) {
    const onKey = (e: KeyboardEvent) => {
      // 文字を打つ欄（フレーズ名など）の中では何もしない
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return;
      const mod = e.ctrlKey || e.metaKey;
      let action: InputAction | undefined;
      if (mod && e.key.toLowerCase() === 's') action = { kind: 'save' };
      else if (mod || e.altKey) return;
      else if (/^[a-g]$/i.test(e.key)) {
        const command = enterCommand(ctx, e.key.toUpperCase() as Letter);
        if (command) action = { kind: 'command', command };
      } else if (e.key === '0') {
        const command = enterCommand(ctx, null);
        if (command) action = { kind: 'command', command };
      } else if (e.key in DURATION_KEYS) action = { kind: 'setDuration', len: DURATION_KEYS[e.key]! };
      if (!action) return;
      e.preventDefault();
      emit(action);
    };
    target.addEventListener('keydown', onKey);
    return () => target.removeEventListener('keydown', onKey);
  },
};
