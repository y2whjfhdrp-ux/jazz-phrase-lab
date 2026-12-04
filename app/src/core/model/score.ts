// 楽譜データ（正本）の形。設計文書§4.2。
// Zodで書くと「データの形の検査」と「TypeScriptの型」が1か所で済む。
// 形はPOC-04の内部データ（記譜どおり：書いた音符1つ＝1イベント、タイは印）に、
// コードのid・調号と分析用調性の区間・基準キー・データの版を足したもの。
// 時間はすべてTick（四分音符＝960）の整数で、曲の頭からの位置。
import { z } from 'zod';
import { METERS, NOTE_TYPES } from './tick';

const tick = z.number().int().nonnegative();
const positiveTick = z.number().int().positive();
const id = z.string().min(1);
const step = z.enum(['C', 'D', 'E', 'F', 'G', 'A', 'B']);

/** 音高（実音）。alterは -2〜2（𝄫〜𝄪） */
export const Pitch = z.strictObject({
  step,
  alter: z.number().int().min(-2).max(2),
  octave: z.number().int().min(0).max(9),
});
export type Pitch = z.infer<typeof Pitch>;

/** 調の名前（基準キー・分析用調性に使う） */
export const KeyName = z.strictObject({
  tonic: z.strictObject({ step, alter: z.number().int().min(-1).max(1) }),
  mode: z.enum(['major', 'minor']),
});
export type KeyName = z.infer<typeof KeyName>;

export const NoteTypeName = z.enum(NOTE_TYPES.map(([t]) => t) as [string, ...string[]]);

/** 臨時記号の表示（POC-04から。音高はpitchが正、こちらは見た目だけ） */
export const Accidental = z.strictObject({
  value: z.string(),
  parentheses: z.boolean().optional(),
  bracket: z.boolean().optional(),
  cautionary: z.boolean().optional(),
  editorial: z.boolean().optional(),
});

export const Articulation = z.enum(['accent', 'staccato', 'tenuto']);
export type Articulation = z.infer<typeof Articulation>;

/** 前打音（主音の直前に置く。時間は持たない） */
export const GraceNote = z.strictObject({
  id,
  pitch: Pitch,
  type: NoteTypeName.optional(),
  slash: z.boolean().optional(),
  acc: Accidental.optional(),
});
export type GraceNote = z.infer<typeof GraceNote>;

/** 連符（1段だけ。groupが同じ音符が1つの連符） */
export const Tuplet = z.strictObject({
  actual: z.number().int().positive(),
  normal: z.number().int().positive(),
  group: id,
  normalType: NoteTypeName.optional(),
});

/** 音符・休符1つ（記譜どおり）。restがtrueならpitchはない */
export const NoteEvent = z
  .strictObject({
    id,
    at: tick,
    len: positiveTick,
    pitch: Pitch.optional(),
    rest: z.literal(true).optional(),
    /** 全休符として書く（拍子にかかわらず小節全体の休み） */
    measureRest: z.literal(true).optional(),
    /** 書き方（音符の種類・付点）。なければ長さから決める */
    type: NoteTypeName.optional(),
    dots: z.number().int().min(1).max(2).optional(),
    /** 前（stop）・後ろ（start）の音とタイでつながる */
    tie: z.strictObject({ start: z.boolean(), stop: z.boolean() }).optional(),
    tuplet: Tuplet.optional(),
    graces: z.array(GraceNote).min(1).optional(),
    artic: z.array(Articulation).min(1).optional(),
    acc: Accidental.optional(),
  })
  .refine((e) => (e.rest ? e.pitch === undefined : e.pitch !== undefined), {
    message: '音符には音高が、休符には音高なしが必要です',
  });
export type NoteEvent = z.infer<typeof NoteEvent>;

/** コード（音符とは独立に、拍の途中にも置ける。FR-ED-11）。中身はMusicXMLの<harmony>と同じ考え方 */
export const ChordEvent = z.strictObject({
  id,
  at: tick,
  root: z.strictObject({ step, alter: z.number().int().min(-2).max(2) }),
  /** MusicXMLのkind（major-seventh、dominant など） */
  kind: z.string().min(1),
  kindAttrs: z.record(z.string(), z.string()).optional(),
  degrees: z
    .array(
      z.strictObject({
        value: z.number().int(),
        alter: z.number().int(),
        type: z.string().optional(),
        typeText: z.string().optional(),
        valueText: z.string().optional(),
        hidden: z.boolean().optional(),
      }),
    )
    .optional(),
  bass: z
    .strictObject({
      step,
      alter: z.number().int().min(-2).max(2),
      separator: z.string().optional(),
    })
    .optional(),
  hidden: z.boolean().optional(),
});
export type ChordEvent = z.infer<typeof ChordEvent>;

/** 小節 */
export const Measure = z.strictObject({
  at: tick,
  len: positiveTick,
  time: z.enum(METERS),
  /** 曲頭の弱起の小節（短くてよい） */
  pickup: z.literal(true).optional(),
  /** 拍のまとめ方（Tickの列）。なければ拍子ごとの既定（tick.tsのBEAT_GROUPS） */
  beams: z.array(positiveTick).min(1).optional(),
  /** 右端の縦線（MusicXMLのbar-style：light-light＝複縦線、light-heavy＝終止線） */
  barRight: z.string().optional(),
});
export type Measure = z.infer<typeof Measure>;

/** 調号の区間：measure番目の小節（0から数える）から次の区間まで */
export const KeySpan = z.strictObject({
  measure: z.number().int().nonnegative(),
  fifths: z.number().int().min(-7).max(7),
});
export type KeySpan = z.infer<typeof KeySpan>;

/** 分析用調性の区間（調号とは独立。FR-ED-10・FR-AN-06） */
export const AnalysisKeySpan = z.strictObject({
  measure: z.number().int().nonnegative(),
  key: KeyName,
});
export type AnalysisKeySpan = z.infer<typeof AnalysisKeySpan>;

/** スラー（音符または前打音のidからidまで） */
export const Slur = z.strictObject({ from: id, to: id });

/** 楽譜データの版。形を変えたら上げて、古い版を読み替える処理を足す */
export const SCORE_VERSION = 1;

export const Score = z.strictObject({
  version: z.literal(SCORE_VERSION),
  clef: z.enum(['treble', 'bass']),
  /** 移調の基準キー（調号・分析用調性とは別。要件Q6・FR-TR-01）。未設定はnull */
  referenceKey: KeyName.nullable(),
  measures: z.array(Measure).min(1),
  keys: z.array(KeySpan).min(1),
  analysisKeys: z.array(AnalysisKeySpan),
  events: z.array(NoteEvent),
  chords: z.array(ChordEvent),
  slurs: z.array(Slur),
});
export type Score = z.infer<typeof Score>;
