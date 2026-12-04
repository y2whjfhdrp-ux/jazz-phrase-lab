// A4 コード の処理表。
// S1では中身が空（notImplemented）。A4 の作業はこのファイル（と、必要なら handlers/a4-*.ts）だけを書き換える。
import { notImplemented, type HandlerTable } from '../types';
import type { A4Type } from '../commands';

const todo = notImplemented('A4');

export const a4Handlers: HandlerTable<A4Type> = {
  'chord.set': todo,
  'chord.delete': todo,
};
