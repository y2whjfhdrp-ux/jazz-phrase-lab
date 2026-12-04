// A1 基本の編集（上書き・挿入・削除・音価・臨時記号・小節の追加削除） の処理表。
// A1 の作業はこのファイル（と handlers/a1-*.ts）だけを書き換える。
//   a1-enter.ts    音・休符を入れる（上書き・挿入）
//   a1-notes.ts    消す・音高・半音／オクターブ上下・長さ
//   a1-measures.ts 小節の追加・削除
//   a1-core.ts     共通の道具（鳴る音の列で編集して正本に戻す・16小節の上限）
//   a1-pitch.ts    半音の上げ下げの綴り
import type { HandlerTable } from '../types';
import type { A1Type } from '../commands';
import { enterNote } from './a1-enter';
import { addMeasures, deleteMeasure } from './a1-measures';
import { deleteNotes, setLength, setPitch, shiftNotes } from './a1-notes';

export const a1Handlers: HandlerTable<A1Type> = {
  'note.enter': enterNote,
  'note.delete': deleteNotes,
  'note.setPitch': setPitch,
  'note.shift': shiftNotes,
  'note.setLength': setLength,
  'measure.add': addMeasures,
  'measure.delete': deleteMeasure,
};
