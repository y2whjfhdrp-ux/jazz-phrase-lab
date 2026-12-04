// apply と処理表（handlers）の約束。
import type { Score } from '../model/score';
import type { CommandOf, CommandType } from './commands';

/** 編集のあとの選択位置（次に入力する場所・選んでいる音） */
export type Selection =
  /** 入力カーソル：次の音を入れる位置 */
  | { kind: 'cursor'; at: number }
  /** 音符（または前打音・コード）を選んでいる */
  | { kind: 'items'; ids: string[] }
  /** 区間 [from, to) を選んでいる */
  | { kind: 'range'; from: number; to: number };

/** 編集の結果。断るとき（17小節目など）は ok: false と理由を返し、楽譜は変えない */
export type ApplyResult =
  | { ok: true; score: Score; selection: Selection }
  | { ok: false; code: string; message: string };

/** 処理に渡す道具 */
export interface EditContext {
  /** 新しい音符・コードのIDを作る（重ならない） */
  newId(prefix: 'n' | 'g' | 'c' | 't'): string;
}

/** 1種類のコマンドの処理。scoreは書き換えず、新しい楽譜を返す */
export type Handler<T extends CommandType> = (score: Score, command: CommandOf<T>, ctx: EditContext) => ApplyResult;

/** 処理表：コマンドの種類ごとに処理を1つ */
export type HandlerTable<T extends CommandType> = { [K in T]: Handler<K> };

/** まだ中身のない処理（S1で置いておき、担当の作業が書き換える） */
export function notImplemented(owner: string): (score: Score, command: { type: string }) => ApplyResult {
  return (_score, command) => ({
    ok: false,
    code: 'not-implemented',
    message: `「${command.type}」はまだ作っていません（${owner}で作ります）`,
  });
}
