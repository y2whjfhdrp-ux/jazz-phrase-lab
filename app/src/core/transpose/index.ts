// 移調の芯（Phase 3設計§4.1）。音は出さない。正本は変えずに、新しい楽譜を返す。
// 約束（型と関数の形）はH0、中身はT1。練習タブの画面（T2）と上書きのコマンド score.transpose（T2）が使う。
// POC-05の決定：
// - 音符・コードネーム（根音・分数コードのベース）・調号・分析用調性・基準キーを同じ音程で動かす
// - 12キーの既定の綴り：長調はD♭・G♭・B、短調はC♯・F♯・G♯
// - 移調で新しく生まれたダブル♯・ダブル♭は簡単な綴りに直す。もとからあるものは残す
// - 調号が8個以上になる区間は異名同音の調に直す。分析用調性だけが8個以上なら直さずに知らせる
// - 移調は常に正本から計算する（移調した楽譜をさらに移調しない）。音符のidは変えない
import type { KeyName, Pitch, Score } from '../model/score';
import type { Interval } from './types';

export { Interval, Octave } from './types';

/** 移調の知らせ（画面に出す。楽譜は返す） */
export type TransposeNotice =
  /** 分析用調性が調号8個以上の調になった（直さずに知らせる） */
  | { kind: 'analysis-key-far'; measure: number; key: KeyName }
  /** 加線4本以上の音がある（「オクターブを動かせます」と知らせる、設計§4.4） */
  | { kind: 'ledger-lines'; ids: string[]; dir: 'up' | 'down' };

export interface TransposeOptions {
  interval: Interval;
  /** −2〜＋2 */
  octave?: number;
  /** 一時移調中の綴りの手直し（音符id → 綴り。鳴る高さは同じ）。§4.5 */
  respell?: ReadonlyArray<{ id: string; pitch: Pitch }>;
}

export interface TransposeResult {
  score: Score;
  notices: TransposeNotice[];
}

const notYet = (name: string): never => {
  throw new Error(`移調の芯の「${name}」は、まだ作っていません（T1で作ります）`);
};

/** 楽譜全体を移調する（正本は書き換えない） */
export function transposeScore(_score: Score, _options: TransposeOptions): TransposeResult {
  return notYet('transposeScore');
}

/**
 * 基準キー from を to にする音程。上か下かは、元の高さに近いほうを選ぶ（同じ距離なら上、設計§4.2）
 * 例：F → B♭ は完全4度上 { steps: 3, semitones: 5 }
 */
export function intervalBetween(_from: KeyName, _to: KeyName): Interval {
  return notYet('intervalBetween');
}

/** 半音の数（−11〜＋11）から音程を選ぶ。綴りは移った先の調が既定の綴りになるもの */
export function intervalOfSemitones(_semitones: number, _from: KeyName): Interval {
  return notYet('intervalOfSemitones');
}

/** 基準キー。未設定なら最初の調号の長調（「（調号から）」と出すため fromSignature を返す。設計§4.2） */
export function referenceKeyOf(_score: Score): { key: KeyName; fromSignature: boolean } {
  return notYet('referenceKeyOf');
}
