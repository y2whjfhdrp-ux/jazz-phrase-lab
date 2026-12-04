// A3 小節の設定（拍子・調号・連桁・弱起・音部記号・分析用調性・基準キー） の処理表。
// S1では中身が空（notImplemented）。A3 の作業はこのファイル（と、必要なら handlers/a3-*.ts）だけを書き換える。
import { notImplemented, type HandlerTable } from '../types';
import type { A3Type } from '../commands';

const todo = notImplemented('A3');

export const a3Handlers: HandlerTable<A3Type> = {
  'measure.setTime': todo,
  'measure.setKey': todo,
  'measure.setBeams': todo,
  'score.setPickup': todo,
  'score.setClef': todo,
  'measure.setAnalysisKey': todo,
  'score.setReferenceKey': todo,
};
