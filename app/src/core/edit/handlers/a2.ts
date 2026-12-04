// A2 記譜の追加（タイ・連符・前打音・奏法・スラー・綴り直し） の処理表。
//   a2-tie.ts    タイの付け外し
//   a2-tuplet.ts 連符を作る・やめる（連符の中の入れ直し・連符をずらす挿入削除は a1-core.ts の道具）
//   a2-marks.ts  前打音・奏法・スラー・綴り直し
import type { HandlerTable } from '../types';
import type { A2Type } from '../commands';
import { addGrace, addSlur, removeGrace, removeSlur, respell, toggleArtic } from './a2-marks';
import { toggleTie } from './a2-tie';
import { makeTuplet, removeTuplet } from './a2-tuplet';

export const a2Handlers: HandlerTable<A2Type> = {
  'tie.toggle': toggleTie,
  'tuplet.make': makeTuplet,
  'tuplet.remove': removeTuplet,
  'grace.add': addGrace,
  'grace.remove': removeGrace,
  'artic.toggle': toggleArtic,
  'slur.add': addSlur,
  'slur.remove': removeSlur,
  'note.respell': respell,
};
