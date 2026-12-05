// E1 選んだ音への記譜の操作（A2の中身を指で使うためのボタン）。右パネル（PC）・下のシート（iPad）の note-tools に入る。
// 奏法（アクセント・スタッカート・テヌート）、前打音（足す・外す）、スラー（付ける・外す）。
import type { InputAction, InputContext } from '../input/types';
import type { EditorStore } from '../state/editor';
import { articAction, graceAddAction, graceRemoveAction, slurAction } from './toolbar-actions';

export function NoteTools({ editor }: { editor: EditorStore }) {
  const st = () => editor.getState();
  const ctx: InputContext = {
    score: () => st().phrase!.score,
    selection: () => st().selection,
    duration: () => st().duration,
    mode: () => st().mode,
    hits: () => st().hits,
  };
  const send = (a: InputAction | undefined) => a && st().dispatch(a);
  const b = (id: string, label: string, onClick: () => void) => (
    <button type="button" data-testid={id} onClick={onClick}>
      {label}
    </button>
  );
  return (
    <div className="note-tools" data-testid="note-tools">
      <div className="group" aria-label="奏法">
        {b('artic-accent', '＞ アクセント', () => send(articAction(ctx, 'accent')))}
        {b('artic-staccato', '・ スタッカート', () => send(articAction(ctx, 'staccato')))}
        {b('artic-tenuto', '－ テヌート', () => send(articAction(ctx, 'tenuto')))}
      </div>
      <div className="group" aria-label="前打音とスラー">
        {b('grace-add', '前打音＋', () => send(graceAddAction(ctx)))}
        {b('grace-remove', '前打音－', () => send(graceRemoveAction(ctx)))}
        {b('slur', 'スラー', () => send(slurAction(ctx)))}
      </div>
    </div>
  );
}
