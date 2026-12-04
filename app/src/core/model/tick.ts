// 時間の計算（POC-01：四分音符＝960の整数Tick）。
// 画面やブラウザーに頼らない「芯」の部品。

/** 四分音符1つ分のTick数 */
export const TPQ = 960;

/** 使える拍子（POC-04で往復を確かめたもの） */
export const METERS = ['2/2', '2/4', '3/4', '4/4', '5/4', '7/4', '6/8', '7/8', '9/8', '12/8'] as const;
export type Meter = (typeof METERS)[number];

/** 通常小節の上限（弱起の1小節は別に数える）。要件 AT-30 */
export const MAX_NORMAL_MEASURES = 16;

/** 拍子から1小節の長さ（Tick） */
export function measureLength(meter: Meter): number {
  const [n, d] = meter.split('/').map(Number) as [number, number];
  return (n * TPQ * 4) / d;
}

/**
 * 拍のまとまり（Tickの長さの列）。合計は1小節の長さ。
 * 分け直し（renotate）の「まとまりの境目をまたぐ音は分ける」に使う。
 * 連桁の既定（設計文書§8の3：7/8は2＋2＋3）と同じ考え方。
 */
export const BEAT_GROUPS: Record<Meter, readonly number[]> = {
  '2/2': [1920, 1920],
  '2/4': [960, 960],
  '3/4': [960, 960, 960],
  '4/4': [1920, 1920],
  '5/4': [2880, 1920],
  '7/4': [1920, 1920, 2880],
  '6/8': [1440, 1440],
  '7/8': [960, 960, 1440],
  '9/8': [1440, 1440, 1440],
  '12/8': [1440, 1440, 1440, 1440],
};

/** 拍の細かい区切り：これより短い音が区切りをまたぐときは区切りで分ける（x/8は8分、ほかは4分） */
export function subBeat(meter: Meter): number {
  return meter.endsWith('/8') ? TPQ / 2 : TPQ;
}

/** 音符の種類と長さ（付点なし） */
export const NOTE_TYPES = [
  ['whole', 3840],
  ['half', 1920],
  ['quarter', 960],
  ['eighth', 480],
  ['16th', 240],
  ['32nd', 120],
  ['64th', 60],
] as const;
export type NoteType = (typeof NOTE_TYPES)[number][0];

/** 1つの音符（付点は0か1つ）で書ける長さ。長い順 */
export const WRITABLE: readonly { len: number; type: NoteType; dots: 0 | 1 }[] = NOTE_TYPES.flatMap(
  ([type, len], i) => {
    const plain = { len, type, dots: 0 as const };
    return i < NOTE_TYPES.length - 1 ? [{ len: len * 1.5, type, dots: 1 as const }, plain] : [plain];
  },
);

/** その長さを1つの音符で書けるなら、その書き方 */
export function writeAs(len: number): { type: NoteType; dots: 0 | 1 } | undefined {
  const w = WRITABLE.find((x) => x.len === len);
  return w && { type: w.type, dots: w.dots };
}
