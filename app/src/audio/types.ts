// 再生の約束（Phase 1設計§1の①、Phase 3設計§3）。中身はS2（POC-06の timeline.js と audio.js から）、Phase 3の項目はP1。
// 項目はH0で全部決めた。P1は player.ts の中身だけを書く（このファイルは触らない）。
// Phase 5 R1で、12キー練習のための segments と onSegment を足した（設計§2.2）。
import type { Score } from '../core/model/score';
import type { SegmentSource } from '../core/timeline/schedule';

export type { ScheduleSegment, SegmentSource } from '../core/timeline/schedule';

/** ループの範囲（Tick、[from, to)）。null・省略ならループしない */
export interface LoopRange {
  from: number;
  to: number;
}

/** 音色の手軽な直し（設計§3.4）。E5で「あり／なし」を聴き比べる */
export interface ToneOptions {
  /** 音の終わりに短い余韻を付ける */
  release: boolean;
  /** 拍の頭をわずかに強く、ほかを小さく揺らす（±2 dB程度） */
  dynamics: boolean;
}

export interface PlayOptions {
  /** 四分音符／分（40〜320） */
  bpm: number;
  /** 再生を始める位置（Tick） */
  from?: number;
  /** Swingの比率（0.5〜0.75）。null・省略ならEven。x/8の拍子と明示の連符には効かない（POC-06） */
  swing?: number | null;
  /** メトロノーム。省略ならなし */
  metronome?: boolean;
  /** カウントインの小節数（最初の1回だけ）。省略なら0 */
  countIn?: 0 | 1 | 2;
  /** ループ。省略なら1回で終わる */
  loop?: LoopRange | null;
  /** 音色の手直し。省略ならどちらもなし */
  tone?: Partial<ToneOptions>;
  /**
   * セグメントの列（Phase 5 R1：12キー練習。practice/twelve.ts の TwelveRun）。あるときは各セグメントの楽譜を途切れずに続けて鳴らし、
   * play に渡した楽譜は小節の区切りにだけ使う。countIn・from は使わず（カウントインはセグメントごと）、loop は各セグメントで鳴らす範囲になる
   */
  segments?: SegmentSource;
}

/** 再生中に変えられる設定。BPM・Swing・メトロノームは次の小節の頭から、ループ区間は次の繰り返しから（判断点5） */
export type LiveOptions = Pick<PlayOptions, 'bpm' | 'swing' | 'metronome' | 'loop'>;

/** 再生の始まり・終わりの知らせ（Phase 5の練習の自動記録の差し込み口、設計§3.5）。Phase 3では記録しない */
export type PlaySession =
  | { kind: 'start'; options: PlayOptions }
  /** why：end＝最後まで鳴った・stop＝止めた（ボタン・画面の切り替え・隠れた）。passes＝何回鳴らしたか */
  | { kind: 'stop'; why: 'end' | 'stop'; passes: number };

export interface Player {
  /** 音源を読み込んで鳴らし始める。iPadではボタンを押した流れの中で呼ぶ */
  play(score: Score, options: PlayOptions): Promise<void>;
  /** 止める（POC-06：10 msのフェード） */
  stop(): void;
  /** 再生中に設定を変える（判断点5）。再生していなければ何もしない */
  update(options: Partial<LiveOptions>): void;
  /** 再生位置（Tick）を知らせる。再生していなければ null */
  onPosition(listener: (at: number | null) => void): () => void;
  /** 再生の始まり・終わりを知らせる */
  onSession(listener: (e: PlaySession) => void): () => void;
  /**
   * いま何番目のセグメント（12キー練習。ふだんの再生ではループの何回目か）が耳に届いているかを、変わったときに知らせる（Phase 5 R1）。
   * カウントインはその後のセグメントに入る。止まったら null
   */
  onSegment(listener: (index: number | null) => void): () => void;
}
