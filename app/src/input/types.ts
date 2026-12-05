// 入力の約束（設計文書§1の①）。指・キー・画面鍵盤の操作を受けて、編集コマンドを1つ出す。
// 中身はS2（PCキーの最小）、C1（タッチ）、C2（PCキー・画面鍵盤）で作る。
import type { Command } from '../core/edit/commands';
import type { Selection } from '../core/edit/types';
import type { Score } from '../core/model/score';
import type { HitMap } from '../render/types';

/** 入力部品が今の状態を知るための窓口（state から渡す） */
export interface InputContext {
  score(): Score;
  selection(): Selection;
  /** 今選んでいる音価（Tick。付点込み） */
  duration(): number;
  mode(): 'overwrite' | 'insert';
  /** 最後に描いた対応表（タップの位置を音符・音高に直すため） */
  hits(): HitMap | undefined;
  /** 休符を入れる状態か（タッチ：タップした位置に休符を入れる）。ボタンができるまではなし＝音符 */
  rest?(): boolean;
  /** 入力（タップで音を入れる）か選択（タップで音を選ぶ）か。切り替えボタンができるまではなし＝入力 */
  tool?(): 'input' | 'select';
}

/** 入力部品が出すもの：編集コマンドか、楽譜を変えない操作（選択・Undoなど） */
export type InputAction =
  | { kind: 'command'; command: Command }
  /** extend：今の選択とつないで区間にする（Shift＋クリック。A5） */
  | { kind: 'select'; selection: Selection; extend?: true }
  | { kind: 'setDuration'; len: number }
  | { kind: 'setMode'; mode: 'overwrite' | 'insert' }
  | { kind: 'undo' }
  | { kind: 'redo' }
  | { kind: 'copy' }
  /** コピーした中身を、選択の頭（カーソル）に貼る（A5） */
  | { kind: 'paste' }
  | { kind: 'save' };

/** 入力部品1つ（タッチ・PCキー・画面鍵盤） */
export interface InputSource {
  /** 受付を始める。返り値の関数を呼ぶと止まる */
  start(target: HTMLElement, ctx: InputContext, emit: (action: InputAction) => void): () => void;
}

/** iPadの指の動きの数値（POC-03で実機合格。設計文書§3.2）。C1はここを使う */
export const TOUCH = {
  /** これより前に離したら確定（ms） */
  tapMs: 250,
  /** これ以上動いたらスクロール（px） */
  scrollPx: 10,
  /** 調整モード：上下でこれだけ動くと音高1段（px） */
  pitchStepPx: 15,
  /** 調整モード：左右でこれだけ動くと位置1つ（px） */
  posStepPx: 30,
  /** スクロールが止まってから入力しない時間（ms） */
  afterScrollMs: 300,
} as const;
