// A3 小節の設定（拍子・調号・連桁・弱起・音部記号・分析用調性・基準キー） の処理表。
//   a3-time.ts     拍子を変える（小節線を引き直す。POC-01のM05）
//   a3-pickup.ts   弱起を付ける・長さを変える・やめる
//   a3-settings.ts 調号・連桁・音部記号・分析用調性・基準キー（音の位置と高さは変えない）
//   a3-spans.ts    調号などの区間を、小節の並びが変わった後の番号に付け直す道具
import type { HandlerTable } from '../types';
import type { A3Type } from '../commands';
import { setPickup } from './a3-pickup';
import { setAnalysisKey, setBeams, setClef, setKey, setReferenceKey } from './a3-settings';
import { setTime } from './a3-time';

export const a3Handlers: HandlerTable<A3Type> = {
  'measure.setTime': setTime,
  'measure.setKey': setKey,
  'measure.setBeams': setBeams,
  'score.setPickup': setPickup,
  'score.setClef': setClef,
  'measure.setAnalysisKey': setAnalysisKey,
  'score.setReferenceKey': setReferenceKey,
};
