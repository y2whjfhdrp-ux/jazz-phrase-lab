// 再生の約束（設計文書§1の①）。中身はS2（POC-06の timeline.js と audio.js から）。
// BPM以外の設定（Swing・ループ・カウントイン）はPhase 3で PlayOptions に足す。
import type { Score } from '../core/model/score';

export interface PlayOptions {
  /** 四分音符／分 */
  bpm: number;
  /** 再生を始める位置（Tick） */
  from?: number;
}

export interface Player {
  /** 音源を読み込んで鳴らし始める。iPadではボタンを押した流れの中で呼ぶ */
  play(score: Score, options: PlayOptions): Promise<void>;
  /** 止める（POC-06：10 msのフェード） */
  stop(): void;
  /** 再生位置（Tick）を知らせる。再生していなければ null */
  onPosition(listener: (at: number | null) => void): () => void;
}
