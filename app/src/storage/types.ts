// 保存の約束（設計文書§1の①、Phase 2設計§3・§7.2）。
// Phase 2の「版2」：形の版番号・メタデータ・ゴミ箱の印・同期の記録を足した。
// 画面はこの約束（PhraseStore）だけを使い、中身が端末のDBだけか、クラウド同期つきかを知らない。
// 形を変えるときの規則は app/docs/Interfaces.md の「保存データの形を変えるとき」。
import { z } from 'zod';
import type { RomanKey } from '../core/chord/roman';
import { Score } from '../core/model/score';
import type { PracticeEvent } from '../practice/events';

/** このアプリが知っている保存データの版。これより大きい版のデータは「読むだけ」にする（§3.3） */
export const SCHEMA = 2;

/** 参考音源（URL・開始の秒・ひとことメモ）。開き方はL2 */
export const Reference = z.looseObject({
  url: z.string(),
  /** 何秒から聴くか。なくてもよい */
  start: z.number().nonnegative().optional(),
  note: z.string().optional(),
});
export type Reference = z.infer<typeof Reference>;

/** 主音のピッチクラス（Cが0、C♯/D♭が1 … Bが11）。12キー練習・習熟度のキーの呼び方（Phase 5 Q0） */
export const PITCH_CLASSES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;
export type PitchClass = (typeof PITCH_CLASSES)[number];

/** 1つのキーの習熟度。書いていないキーは「未習得」（Phase 5設計§1.1） */
export const MasteryLevel = z.enum(['learning', 'mastered']);
export type MasteryLevel = z.infer<typeof MasteryLevel>;

/**
 * 12キー別の習熟度（FR-LIB-06、Phase 5 Q0）。キーは主音のピッチクラスを文字にしたもの（"0"〜"11"）。
 * 異名同音（F♯とG♭）は同じキー。長調・短調は区別しない（フレーズの基準キーに従う）。中身を書くのはM1
 */
export const Mastery = z.record(z.string().regex(/^(?:[0-9]|1[01])$/), MasteryLevel);
export type Mastery = z.infer<typeof Mastery>;

/**
 * 入っているコレクション1つ（FR-LIB-03、Phase 5 Q0）。コレクションは別の表を作らず、フレーズの中に持つ。
 * order はコレクションの中での並び順（小さい順。間に入れるときは前後の平均）。中身を書くのはC1
 */
export const CollectionEntry = z.looseObject({
  name: z.string().min(1),
  order: z.number().finite(),
});
export type CollectionEntry = z.infer<typeof CollectionEntry>;

/**
 * メタデータ（FR-LIB-02）。知らない項目があっても落とさない（looseObject：新しい版のアプリが足した項目をそのまま持ち運ぶ）。
 * progression（コード進行）は保存のたびに楽譜から自動で作る。
 */
export const Meta = z.looseObject({
  performer: z.string(),
  song: z.string(),
  album: z.string(),
  scales: z.array(z.string()),
  techniques: z.array(z.string()),
  tags: z.array(z.string()),
  references: z.array(Reference),
  progression: z.string(),
  /** 12キー別の習熟度（Phase 5。任意の項目なので版は2のまま） */
  mastery: Mastery.optional(),
  /** 入っているコレクション（Phase 5。任意の項目なので版は2のまま） */
  collections: z.array(CollectionEntry).optional(),
});
export type Meta = z.infer<typeof Meta>;

export const emptyMeta = (): Meta => ({
  performer: '',
  song: '',
  album: '',
  scales: [],
  techniques: [],
  tags: [],
  references: [],
  progression: '',
});

/**
 * 端末だけで使う同期の記録（POC-10の方式）。中身を書くのはF1・G1。
 * - rev：クラウドの版番号（まだ送っていなければ0）
 * - dirty：送信待ち（端末で直して、まだクラウドに届いていない）
 * - pendingOp：送りかけの送信番号（同じ番号で送り直すと重複しない）。なければnull
 * - conflict：競合あり
 */
export const SyncInfo = z.looseObject({
  rev: z.number().int().nonnegative(),
  dirty: z.boolean(),
  pendingOp: z.string().nullable(),
  conflict: z.boolean(),
  /** 今の版（rev）をだれが作ったか：me＝この端末が送って採用された・cloud＝取り込んだ（F1。保存のときに使う） */
  from: z.enum(['me', 'cloud']).optional(),
  /** クラウドに「古い版のアプリなので上書きできない」と断られた（§3.3の③） */
  outdated: z.boolean().optional(),
});
export type SyncInfo = z.infer<typeof SyncInfo>;

export const newSyncInfo = (): SyncInfo => ({ rev: 0, dirty: true, pendingOp: null, conflict: false });

/**
 * MusicXMLから取り込んだフレーズの出どころ（X1）。アプリで作ったフレーズにはない（任意の項目なので版は2のまま）。
 * X2の書き出しで元のパート名を使い、実音に変換したものは「(in C)」を付ける。
 */
export const PhraseOrigin = z.looseObject({
  kind: z.literal('musicxml'),
  /** 読み込んだファイルの名前 */
  fileName: z.string(),
  /** 元のパート名（part-name）。なければ空 */
  partName: z.string(),
  /** 書き出したソフト（MuseScoreなど）。なければ空 */
  software: z.string(),
  /** 移調楽器のパートを実音にして取り込んだとき：MusicXMLの transpose（記譜→実音）と「B♭管」などの呼び名 */
  transpose: z
    .looseObject({ diatonic: z.number().int(), chromatic: z.number().int(), octaveChange: z.number().int() })
    .optional(),
  instrument: z.string().optional(),
});
export type PhraseOrigin = z.infer<typeof PhraseOrigin>;

/** 保存する1件（フレーズ）。版2。外側も知らない項目を落とさない */
export const Phrase = z.looseObject({
  id: z.string().min(1),
  /** 形の版番号（§3.2）。今は2 */
  schema: z.number().int().positive(),
  title: z.string(),
  meta: Meta,
  score: Score,
  /** ISO 8601の日時。登録日＝createdAt */
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  /** ゴミ箱に入れた印。中身は残す */
  deleted: z.boolean(),
  sync: SyncInfo,
  /** MusicXMLから取り込んだときだけ（X1） */
  origin: PhraseOrigin.optional(),
});
export type Phrase = z.infer<typeof Phrase>;

/** 同期の状態（一覧の行・上のバーに出す。表示はF1・L1） */
export type SyncState = 'synced' | 'pending' | 'conflict';

/** 一覧用の要約（表 heads）。一覧・検索はこれだけ読む（楽譜は読まない） */
export interface PhraseHead {
  id: string;
  schema: number;
  title: string;
  meta: Meta;
  createdAt: string;
  updatedAt: string;
  deleted: boolean;
  sync: SyncState;
  /** 自分より新しい版のアプリで保存された：読むだけ（§3.3の①） */
  readOnly: boolean;
  /** 開けない理由（知っている版なのに検査に通らない） */
  problem?: string;
  /** コード進行のローマ数字の列（C2「まとめて見る」）。楽譜から作る端末だけの要約で、同期しない。古い版のアプリが書いた要約にはない */
  roman?: RomanKey;
}

/** get の結果。readOnly なら編集・名前変更・ゴミ箱はできない */
export interface Loaded {
  phrase: Phrase;
  readOnly: boolean;
}

/** 送れない理由（POC-10の分け方。outdated＝アプリの更新が必要） */
export type SyncReason = 'offline' | 'unreachable' | 'paused' | 'resuming' | 'signed-out' | 'not-allowed' | 'outdated';

/** 端末全体の同期の状態と、送れない理由（中身はF1・G1）。F0は「まだクラウドにつないでいない」だけ */
export type StoreStatus =
  | { kind: 'local' }
  | { kind: 'synced' }
  | { kind: 'pending'; count: number; reason?: SyncReason; /** 次に自動で送り直す時刻（G1） */ retryAt?: number }
  | { kind: 'conflict'; count: number };

/** 競合の版（G2）：クラウドの今の版と重なって、別に残された版。見比べの画面で「こちらを残す」を選ぶ */
export interface ConflictVersion {
  conflictId: string;
  phraseId: string;
  /** どの版をもとに直したか・そのときのクラウドの版 */
  baseRev: number;
  serverRev: number;
  title: string;
  score: Score;
  meta: Meta;
  /** ゴミ箱に入れた版か */
  deleted: boolean;
  /** 送った日時（ISO 8601）と端末の名前 */
  savedAt: string;
  device: string;
}

/** 外からの変更の受け取り先。自分の保存でも呼ばれるので、受け取った側で中身を比べること */
export type Unsubscribe = () => void;

export interface PhraseStore {
  /** 一覧用の要約を全部（ゴミ箱の中も含む・新しい順）。楽譜は読まない */
  heads(): Promise<PhraseHead[]>;
  /** なければ undefined。読み替え（migrate）と検査を通してから返す。壊れていれば BrokenPhraseError */
  get(id: string): Promise<Loaded | undefined>;
  /**
   * 端末に保存し、送信待ちにする。コード進行は楽譜から作り直す。保存したものを返す。
   * 新しい版のデータの上書きは ReadOnlyError で断る
   */
  save(phrase: Phrase): Promise<Phrase>;
  /** ゴミ箱に入れる・戻す（削除の印）。中身は消さない */
  trash(id: string): Promise<void>;
  restore(id: string): Promise<void>;
  /**
   * 外からの変更を受け取る入口（§4.2）。idを渡すとその1件、null なら全体の変化で呼ぶ。
   * 別のタブ・同期の取り込みでの変更も届く。やめるときは返り値を呼ぶ
   */
  subscribe(id: string | null, onChange: () => void): Unsubscribe;
  /** 同期の状態（F1・G1） */
  status(): Promise<StoreStatus>;
  /** 待たずに今すぐ送る（G1。上のバーの「今すぐ送る」）。同期のない保存先にはない */
  syncNow?(): Promise<unknown>;
  /** 片付いていない競合の版（古い順）。G2 */
  conflicts(id: string): Promise<ConflictVersion[]>;
  /**
   * 採用（G2）。current＝クラウドの今の版を残す・other＝競合の版を残す。seenRev は見比べたときの今の版。
   * 通信がつながっていない・この端末の編集がまだ送れていない・見ている間に今の版が変わったときは、理由つきで断る。
   * 選ばなかった版もクラウドに残る（POC-10の決定4）
   */
  resolve(conflictId: string, keep: 'current' | 'other', seenRev: number): Promise<void>;
  /**
   * 練習の記録を1行足す（Phase 5 M2）。端末のDBだけ・同期しない・足すだけ（同じidは断る）。形を破る行も断る。
   * 練習の記録を持たない保存先（試験の偽物など）にはない
   */
  addPracticeEvent?(e: PracticeEvent): Promise<void>;
  /** 練習の記録を古い順に。phraseId を渡すとそのフレーズだけ（M2の表示・B2のバックアップ） */
  practiceEvents?(phraseId?: string): Promise<PracticeEvent[]>;
}
