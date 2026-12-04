// A5 区間の削除・貼り付け の処理表。
// S1では中身が空（notImplemented）。A5 の作業はこのファイル（と、必要なら handlers/a5-*.ts）だけを書き換える。
import { notImplemented, type HandlerTable } from '../types';
import type { A5Type } from '../commands';

const todo = notImplemented('A5');

export const a5Handlers: HandlerTable<A5Type> = {
  'range.delete': todo,
  'clip.paste': todo,
};
