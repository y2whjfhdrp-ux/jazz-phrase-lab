// A1 基本の編集（上書き・挿入・削除・音価・臨時記号・小節の追加削除） の処理表。
// S1では中身が空（notImplemented）。S2で note.enter の最小版を a1-enter.ts に入れた。A1 の作業はこのファイル（と、必要なら handlers/a1-*.ts）だけを書き換える。
import { notImplemented, type HandlerTable } from '../types';
import type { A1Type } from '../commands';
import { enterNote } from './a1-enter';

const todo = notImplemented('A1');

export const a1Handlers: HandlerTable<A1Type> = {
  /** S2で最小版（上書きだけ）を入れた。A1が仕上げる */
  'note.enter': enterNote,
  'note.delete': todo,
  'note.setPitch': todo,
  'note.shift': todo,
  'note.setLength': todo,
  'measure.add': todo,
  'measure.delete': todo,
};
