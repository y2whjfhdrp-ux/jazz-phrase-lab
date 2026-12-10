// 描画の約束（設計文書§1の①）。中身はS2（最小）とB1（本番化：一段表示・倍率・前打音・奏法・スラー・コード・連桁・対応表）で作った。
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
  /** 折り返しのとき、1段に入れる小節の最大の数（印刷用ページ D1。なければ幅だけで決める） */
  maxPerRow?: number;
  /** 段に詰めてよい割合（印刷用。render/rows.ts） */
  squeeze?: number;
}

/** 画面の四角（CSSピクセル、SVGの左上が0,0） */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * 音符・休符の片1つの位置（四角は符頭。休符は休符の形）。小節をまたいで分かれた片も、それぞれ1つ。
 * 四角は「符頭だけ」にする（POC-02：前打音や奏法を含むまとまり全体だと主音の位置がずれる）。
 */
export interface NoteHit extends Box {
  /** 正本のイベントid（前打音なら前打音のid） */
  id: string;
  /** 前打音なら主音のid */
  graceOf?: string;
  /** タイでつながった鳴る音の、最初の片のid（core/edit の toSounding と同じ。タイがなければ id と同じ） */
  soundId: string;
  /** この片の開始Tick（前打音は主音の開始） */
  at: number;
  /** この片の長さ（前打音は0） */
  len: number;
  /** 小節の番号（0から） */
  measure: number;
  /** 段の番号（0から） */
  row: number;
  rest?: true;
}

/** コードネームの文字の位置 */
export interface ChordHit extends Box {
  id: string;
  at: number;
  row: number;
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
  /** この段が受け持つ縦の範囲（タップがどの段かを決める。段と段の間は半分ずつ） */
  y0: number;
  y1: number;
  /** この段の最初・終わりのTick */
  from: number;
  to: number;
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
  /** 全体の大きさ（CSSピクセル）。一段表示では横に長くなる */
  width: number;
  height: number;
  hits: HitMap;
}

/** 描画部品の入口（score-render.ts の renderScore）。対応表を引く道具は hit.ts */
export type RenderScore = (score: Score, options: RenderOptions) => RenderResult;
