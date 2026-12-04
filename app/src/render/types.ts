// 描画の約束（設計文書§1の①）。中身はS2（最小）とB1（本番化）で作る。
// 楽譜と表示設定を渡すと、SVGと「画面の位置→音符・時間・音高」の対応表を返す。
import type { Score } from '../core/model/score';
import type { Selection } from '../core/edit/types';

export interface RenderOptions {
  /** 折り返し（iPad・PCの既定）か、一段に横長か */
  layout: 'wrap' | 'line';
  /** 倍率 0.75〜1.5（POC-03：入力は1.5を前提） */
  zoom: number;
  /** 描ける幅（CSSピクセル） */
  width: number;
  theme: 'light' | 'dark';
  selection?: Selection;
  /** 入力カーソルの位置（Tick） */
  cursor?: number;
  /** 再生中の位置（Tick） */
  playhead?: number;
}

/** 画面の四角（CSSピクセル、SVGの左上が0,0） */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 音符の片1つの位置。小節をまたいで分かれた片も、それぞれ1つ */
export interface NoteHit extends Box {
  /** 正本のイベントid（前打音なら前打音のid） */
  id: string;
  /** 前打音なら主音のid */
  graceOf?: string;
}

export interface ChordHit extends Box {
  id: string;
}

/** 段（五線1本分）。y方向の位置から音高を割り出すのに使う */
export interface StaffRow {
  /** この段に描いた小節の番号（0から） */
  measures: number[];
  /** 第5線（いちばん上の線）のy */
  topLineY: number;
  /** 線と線の間隔 */
  lineGap: number;
  x0: number;
  x1: number;
}

/** 時間と横位置の対応（音符のない拍の途中にコードを置く、カーソルを動かすのに使う） */
export interface TimeColumn {
  at: number;
  x: number;
  row: number;
}

/** 「画面の位置→音符・時間・音高」の対応表 */
export interface HitMap {
  notes: NoteHit[];
  chords: ChordHit[];
  rows: StaffRow[];
  columns: TimeColumn[];
}

export interface RenderResult {
  svg: SVGSVGElement;
  width: number;
  height: number;
  hits: HitMap;
}

/** 描画部品の入口。B1で作る */
export type RenderScore = (score: Score, options: RenderOptions) => RenderResult;
