// 編集コマンドの一覧（設計文書§1の②）。
// タッチ・PCキー・画面鍵盤のどこから来ても、まずこの形の「命令」に変えてから apply に渡す。
// 種類はここで全部先に決めておき（S1）、中身は担当の作業が handlers/ の自分のファイルに書く。
// 新しい種類を足すときは、このファイルと担当の handlers ファイルの両方に足す（型の検査が抜けを教えてくれる）。
//
// Undo/Redo・選択・コピーはコマンドにしない（楽譜を変えないため）。state（S2・A5）で扱う。
import { z } from 'zod';
import { Articulation, ChordEvent, GraceNote, KeyName, NoteTypeName, Pitch } from '../model/score';
import { METERS } from '../model/tick';
import { Interval, Octave } from '../transpose/types';

const tick = z.number().int().nonnegative();
const len = z.number().int().positive();
const id = z.string().min(1);
const measureIndex = z.number().int().nonnegative();
/** 上書き（標準）か挿入か。要件§5.1 */
const mode = z.enum(['overwrite', 'insert']);

const cmd = <T extends string, S extends z.ZodRawShape>(type: T, shape: S) =>
  z.strictObject({ type: z.literal(type), ...shape });

/** A1 基本の編集 */
export const A1_COMMANDS = [
  /** 位置atに長さlenの音（pitchがnullなら休符）を入れる */
  cmd('note.enter', { at: tick, len, pitch: Pitch.nullable(), mode }),
  /** 音を消す。上書きモードは休符に置き換え、挿入モードは後ろを詰める */
  cmd('note.delete', { ids: z.array(id).min(1), mode }),
  /** 音高を指定の音に変える（画面鍵盤・五線のタップ） */
  cmd('note.setPitch', { id, pitch: Pitch }),
  /** 半音（▲▼・↑↓）またはオクターブ（Ctrl＋↑↓）上げ下げ。綴りは上は♯、下は♭ */
  cmd('note.shift', { ids: z.array(id).min(1), by: z.enum(['semitone', 'octave']), dir: z.union([z.literal(1), z.literal(-1)]) }),
  /** 長さを変える（音価ボタン・数字キー・付点） */
  cmd('note.setLength', { id, len, mode }),
  /** 小節を後ろに足す（afterの次。-1なら曲頭）。通常16小節を超えるときは断る（AT-30） */
  cmd('measure.add', { after: z.number().int().min(-1), count: z.number().int().positive().default(1) }),
  /** 小節を消す */
  cmd('measure.delete', { index: measureIndex }),
] as const;

/** A2 記譜の追加 */
export const A2_COMMANDS = [
  /** 次の音とのタイを付ける・外す */
  cmd('tie.toggle', { id }),
  /** atから、unit（1つ分の長さ）×normal の長さを actual 個の連符にする（三連符は actual 3・normal 2） */
  cmd('tuplet.make', { at: tick, unit: len, actual: z.number().int().positive(), normal: z.number().int().positive() }),
  /** 連符をやめる */
  cmd('tuplet.remove', { group: id }),
  /** 音符idの前に前打音を足す（複数は順に足す） */
  cmd('grace.add', { id, pitch: Pitch, slash: z.boolean().default(true) }),
  cmd('grace.remove', { graceId: id }),
  /** 奏法（アクセント・スタッカート・テヌート）を付ける・外す */
  cmd('artic.toggle', { ids: z.array(id).min(1), artic: Articulation }),
  cmd('slur.add', { from: id, to: id }),
  cmd('slur.remove', { from: id, to: id }),
  /** 綴りを変える（鳴る高さは同じ。例：G4→F𝄪4。Jキー・下のシートの候補） */
  cmd('note.respell', { id, pitch: Pitch }),
] as const;

/** A3 小節の設定 */
export const A3_COMMANDS = [
  /** index番目の小節から後ろ（次の拍子変更まで）の拍子を変え、音を小節に分け直す。音は消さない */
  cmd('measure.setTime', { index: measureIndex, time: z.enum(METERS) }),
  /** index番目の小節から調号を変える。音高は変えない */
  cmd('measure.setKey', { index: measureIndex, fifths: z.number().int().min(-7).max(7) }),
  /** 拍のまとめ方（連桁）を変える。nullで拍子の既定に戻す（設計文書§8の3） */
  cmd('measure.setBeams', { index: measureIndex, beams: z.array(len).min(1).nullable() }),
  /** 弱起をつける（長さlen）・やめる（null） */
  cmd('score.setPickup', { len: len.nullable() }),
  /** 音部記号（ト・ヘ）。音高は変えない */
  cmd('score.setClef', { clef: z.enum(['treble', 'bass']) }),
  /** index番目の小節から分析用調性を変える。nullでその区間を消す */
  cmd('measure.setAnalysisKey', { index: measureIndex, key: KeyName.nullable() }),
  /** 移調の基準キー */
  cmd('score.setReferenceKey', { key: KeyName.nullable() }),
] as const;

/** A4 コード（挿入モードでもコードの位置は動かさない：設計文書§8の5） */
export const A4_COMMANDS = [
  /** 位置atにコードを置く（あれば置き換える）。拍の途中も可（FR-ED-11） */
  cmd('chord.set', { at: tick, chord: ChordEvent.omit({ id: true, at: true }) }),
  cmd('chord.delete', { id }),
] as const;

/** A5 区間の編集（選択・コピー・Undoそのものは state 側） */
export const A5_COMMANDS = [
  /** 区間 [from, to) の音を消す（上書き：休符に、挿入：詰める） */
  cmd('range.delete', { from: tick, to: tick, mode }),
  /** コピーした中身を位置atに貼る */
  cmd('clip.paste', {
    at: tick,
    mode,
    clip: z.strictObject({
      /** 区間の長さ */
      len,
      /** 区間の頭を0とした、鳴る音の並び（タイでつながった片は1つにまとめたもの） */
      notes: z.array(
        z.strictObject({
          at: tick,
          len,
          pitch: Pitch.nullable(),
          artic: z.array(Articulation).optional(),
          /** 前打音（A5で追加。IDは貼るときに作り直す） */
          graces: z.array(GraceNote.omit({ id: true })).min(1).optional(),
          /** 連符の音（A5で追加）。groupはクリップの中だけの名前で、貼るときに作り直す */
          tuplet: z
            .strictObject({
              actual: z.number().int().positive(),
              normal: z.number().int().positive(),
              group: id,
              normalType: NoteTypeName.optional(),
              type: NoteTypeName.optional(),
              dots: z.number().int().min(1).max(2).optional(),
            })
            .optional(),
        }),
      ),
      chords: z.array(ChordEvent.omit({ id: true })),
    }),
  }),
] as const;

/** Phase 3 T2 移調の上書き（一時移調した楽譜を正本にする。設計§4.3）。種類はH0で決め、中身はT2 */
export const T2_COMMANDS = [
  /**
   * 正本を interval（＋octave）だけ移調する。移調した楽譜まるごとではなく音程で持つ（記録が小さく、Undo・同期がそのまま使える）。
   * respell：一時移調中に手直しした綴り（音符id → 移調後の綴り。鳴る高さは同じ）。§4.5
   */
  cmd('score.transpose', {
    interval: Interval,
    octave: Octave,
    respell: z.array(z.strictObject({ id, pitch: Pitch })).optional(),
  }),
] as const;

export const Command = z.discriminatedUnion('type', [
  ...A1_COMMANDS,
  ...A2_COMMANDS,
  ...A3_COMMANDS,
  ...A4_COMMANDS,
  ...A5_COMMANDS,
  ...T2_COMMANDS,
]);
export type Command = z.infer<typeof Command>;
export type CommandType = Command['type'];
/** 種類を指定してコマンドの型を取り出す */
export type CommandOf<T extends CommandType> = Extract<Command, { type: T }>;

type TypeOf<L extends readonly { shape: { type: z.ZodLiteral<string> } }[]> = z.infer<L[number]['shape']['type']>;
export type A1Type = TypeOf<typeof A1_COMMANDS>;
export type A2Type = TypeOf<typeof A2_COMMANDS>;
export type A3Type = TypeOf<typeof A3_COMMANDS>;
export type A4Type = TypeOf<typeof A4_COMMANDS>;
export type A5Type = TypeOf<typeof A5_COMMANDS>;
export type T2Type = TypeOf<typeof T2_COMMANDS>;

/** どの作業がどのコマンドの中身を書くか（テストと説明用） */
export const OWNER = {
  A1: A1_COMMANDS.map((c) => c.shape.type.value),
  A2: A2_COMMANDS.map((c) => c.shape.type.value),
  A3: A3_COMMANDS.map((c) => c.shape.type.value),
  A4: A4_COMMANDS.map((c) => c.shape.type.value),
  A5: A5_COMMANDS.map((c) => c.shape.type.value),
  T2: T2_COMMANDS.map((c) => c.shape.type.value),
} as const;
