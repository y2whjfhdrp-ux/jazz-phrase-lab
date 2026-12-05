// A5 区間の削除・貼り付け の処理表。
// A5 の作業はこのファイル（と handlers/a5-*.ts）だけを書き換える。
//   a5-clip.ts  区間を消す・貼る、コピーの道具（copyClip）
// Undo/Redo・選択・コピーは楽譜を変えないので、コマンドにせず state/editor.ts で扱う。
import type { HandlerTable } from '../types';
import type { A5Type } from '../commands';
import { deleteRange, pasteClip } from './a5-clip';

export const a5Handlers: HandlerTable<A5Type> = {
  'range.delete': deleteRange,
  'clip.paste': pasteClip,
};
