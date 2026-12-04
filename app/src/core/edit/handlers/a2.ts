// A2 記譜の追加（タイ・連符・前打音・奏法・スラー・綴り直し） の処理表。
// S1では中身が空（notImplemented）。A2 の作業はこのファイル（と、必要なら handlers/a2-*.ts）だけを書き換える。
import { notImplemented, type HandlerTable } from '../types';
import type { A2Type } from '../commands';

const todo = notImplemented('A2');

export const a2Handlers: HandlerTable<A2Type> = {
  'tie.toggle': todo,
  'tuplet.make': todo,
  'tuplet.remove': todo,
  'grace.add': todo,
  'grace.remove': todo,
  'artic.toggle': todo,
  'slur.add': todo,
  'slur.remove': todo,
  'note.respell': todo,
};
