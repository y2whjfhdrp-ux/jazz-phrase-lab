// 再生の設定を端末に覚える（Phase 3設計§3.3、判断点2）。約束はH0、中身はP2。
// - フレーズごとの「最後に使った設定」：localStorage の PRACTICE_KEY に、フレーズのidごと。直近 PRACTICE_MAX 件まで
// - 既定の練習設定：設定画面で決める。まだ練習したことのないフレーズを開いたときに使う
// - どちらも同期しない。保存データ（phrases）の形は変えない（BPMを変えただけで競合が出ないように）
import type { KeyName } from '../core/model/score';

/** ループ：なし・全体・区間（小節の番号、0から。終わりの小節も含む） */
export type LoopSetting = { kind: 'off' } | { kind: 'all' } | { kind: 'range'; fromMeasure: number; toMeasure: number };

/** 一時移調（保存しない）。key があればそのキーへ、なければ semitones（−11〜＋11）。octave は −2〜＋2 */
export interface TransposeSetting {
  key: KeyName | null;
  semitones: number;
  octave: number;
}

export interface PracticeSettings {
  /** 四分音符／分。40〜320 */
  bpm: number;
  /** null＝Even。数のときはSwingの比率（0.5〜0.75。0.67なら67:33） */
  swing: number | null;
  metronome: boolean;
  /** カウントインの小節数（最初の1回だけ） */
  countIn: 0 | 1 | 2;
  loop: LoopSetting;
  transpose: TransposeSetting;
}

export const BPM_RANGE = { min: 40, max: 320 } as const;
export const SWING_RANGE = { min: 0.5, max: 0.75 } as const;
/** Swingの目安のボタン（58・62・67） */
export const SWING_PRESETS = [0.58, 0.62, 0.67] as const;

export const DEFAULT_PRACTICE: PracticeSettings = {
  bpm: 120,
  swing: null,
  metronome: true,
  countIn: 1,
  loop: { kind: 'off' },
  transpose: { key: null, semitones: 0, octave: 0 },
};

/** フレーズごとの設定を覚える場所（形を変えたら v2 にする） */
export const PRACTICE_KEY = 'jpl.practice.v1';
/** 既定の練習設定を覚える場所 */
export const PRACTICE_DEFAULTS_KEY = 'jpl.practiceDefaults.v1';
/** 覚えておくフレーズの数（古いものから捨てる。localStorageの容量を超えないため） */
export const PRACTICE_MAX = 500;

const copy = (s: PracticeSettings): PracticeSettings => structuredClone(s);

/** 既定の練習設定（P2で、PRACTICE_DEFAULTS_KEY から読むようにする） */
export function loadDefaults(): PracticeSettings {
  return copy(DEFAULT_PRACTICE);
}

/** そのフレーズで最後に使った設定。なければ既定の練習設定（P2で、PRACTICE_KEY から読むようにする） */
export function loadPractice(_phraseId: string): PracticeSettings {
  return loadDefaults();
}

/** そのフレーズの設定を覚える（P2） */
export function savePractice(_phraseId: string, _settings: PracticeSettings): void {
  throw new Error('再生の設定を覚える処理は、まだ作っていません（P2で作ります）');
}

/** 既定の練習設定を覚える（P2） */
export function saveDefaults(_settings: PracticeSettings): void {
  throw new Error('既定の練習設定を覚える処理は、まだ作っていません（P2で作ります）');
}
