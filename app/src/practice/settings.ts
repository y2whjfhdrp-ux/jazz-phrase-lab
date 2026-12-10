// 再生の設定を端末に覚える（Phase 3設計§3.3、判断点2）。約束はH0、中身はP2。
// 読めない・壊れた値は投げずに既定へ戻す（覚えておけなくても練習はできるように）。
// - フレーズごとの「最後に使った設定」：localStorage の PRACTICE_KEY に、フレーズのidごと。直近 PRACTICE_MAX 件まで
// - 既定の練習設定：設定画面で決める。まだ練習したことのないフレーズを開いたときに使う
// - どちらも同期しない。保存データ（phrases）の形は変えない（BPMを変えただけで競合が出ないように）
// Phase 5 Q0：12キー練習の設定（twelve）とオクターブの手動／自動（transpose.octaveMode）を任意の項目で足した。
// 今までに覚えた値にはないので、使う所は twelveOf()・octaveModeOf() で既定を補って読む。中身はR1・R2・O1。
// 音域（実音の最低音・最高音）は、フレーズごとではなく端末に1つ（RANGE_KEY）。中身はO1。
import { KeyName } from '../core/model/score';

/** ループ：なし・全体・区間（小節の番号、0から。終わりの小節も含む） */
export type LoopSetting = { kind: 'off' } | { kind: 'all' } | { kind: 'range'; fromMeasure: number; toMeasure: number };

/** 一時移調（保存しない）。key があればそのキーへ、なければ semitones（−11〜＋11）。octave は −2〜＋2 */
export interface TransposeSetting {
  key: KeyName | null;
  semitones: number;
  octave: number;
  /** オクターブの決め方（Phase 5 O1）：manual＝octave のまま、auto＝音域に収まるものを選ぶ。なければ manual */
  octaveMode?: OctaveMode;
}

export type OctaveMode = 'manual' | 'auto';

/** 12キーの順番：半音上がる・半音下がる・4度圏・5度圏・ランダム・任意（FR-PL-07） */
export const TWELVE_ORDERS = ['up', 'down', 'fourths', 'fifths', 'random', 'custom'] as const;
export type TwelveOrder = (typeof TWELVE_ORDERS)[number];
/** カウントインを入れる所：最初だけ・各キーの頭・各反復の頭（FR-PL-06） */
export const COUNT_IN_EVERY = ['first', 'key', 'repeat'] as const;
export type CountInEvery = (typeof COUNT_IN_EVERY)[number];

/** 12キー練習の設定（Phase 5設計§2.1。フレーズごと・端末ごと） */
export interface TwelveSetting {
  /** オフのときは今までどおりの再生 */
  enabled: boolean;
  order: TwelveOrder;
  /** 開始キー（主音のピッチクラス 0〜11）。null＝フレーズの基準キー。ランダムのときは使わない */
  start: number | null;
  /** 任意の順（0〜11をちょうど1回ずつ） */
  custom: number[];
  /** 各キーの反復回数（1〜8） */
  repeat: number;
  countInEvery: CountInEvery;
  /** 一巡したら：止める・最初から繰り返す（要件§7.2） */
  atEnd: 'stop' | 'loop';
}

export const TWELVE_REPEAT = { min: 1, max: 8 } as const;

export const DEFAULT_TWELVE: TwelveSetting = {
  enabled: false,
  order: 'fourths',
  start: null,
  custom: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  repeat: 2,
  countInEvery: 'first',
  atEnd: 'stop',
};

/** 音域（実音。MIDIの番号：C4＝60）。O1の自動調整に使う */
export interface RangeSetting {
  low: number;
  high: number;
}
/** 初期値はトロンボーンのよく使う音域 E2〜B♭4（Phase 5設計の判断点6） */
export const DEFAULT_RANGE: RangeSetting = { low: 40, high: 70 };
/** 選べる音（ピアノの鍵盤 A0〜C8） */
export const RANGE_LIMIT = { min: 21, max: 108 } as const;
/** 音域を覚える場所（端末に1つ） */
export const RANGE_KEY = 'jpl.range.v1';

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
  /** 12キー練習（Phase 5）。なければ DEFAULT_TWELVE。読むときは twelveOf() */
  twelve?: TwelveSetting;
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

/** localStorage のうち、ここで使う所だけ（テストでは差し替える） */
export type SettingsStorage = Pick<Storage, 'getItem' | 'setItem'>;
const local = (): SettingsStorage | undefined => (typeof localStorage === 'undefined' ? undefined : localStorage);

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isInt = (v: unknown): v is number => isNum(v) && Number.isInteger(v);

function normalizeLoop(v: unknown, base: LoopSetting): LoopSetting {
  const o = v as Partial<{ kind: string; fromMeasure: unknown; toMeasure: unknown }> | null;
  if (o?.kind === 'off' || o?.kind === 'all') return { kind: o.kind };
  if (o?.kind === 'range' && isInt(o.fromMeasure) && isInt(o.toMeasure) && o.fromMeasure >= 0 && o.toMeasure >= 0)
    return { kind: 'range', fromMeasure: Math.min(o.fromMeasure, o.toMeasure), toMeasure: Math.max(o.fromMeasure, o.toMeasure) };
  return structuredClone(base);
}

function normalizeTranspose(v: unknown, base: TransposeSetting): TransposeSetting {
  if (!v || typeof v !== 'object') return structuredClone(base);
  const o = v as Partial<Record<keyof TransposeSetting, unknown>>;
  const key = o.key === null ? null : KeyName.safeParse(o.key).success ? (structuredClone(o.key) as KeyName) : o.key === undefined ? structuredClone(base.key) : null;
  const mode = isOctaveMode(o.octaveMode) ? o.octaveMode : o.octaveMode === undefined ? base.octaveMode : undefined;
  return {
    key,
    semitones: isNum(o.semitones) ? clamp(Math.round(o.semitones), -11, 11) : base.semitones,
    octave: isNum(o.octave) ? clamp(Math.round(o.octave), -2, 2) : base.octave,
    ...(mode && { octaveMode: mode }),
  };
}

const isOctaveMode = (v: unknown): v is OctaveMode => v === 'manual' || v === 'auto';

/** オクターブの決め方（覚えていなければ手動） */
export const octaveModeOf = (t: TransposeSetting): OctaveMode => (isOctaveMode(t.octaveMode) ? t.octaveMode : 'manual');

const isPc = (v: unknown): v is number => isInt(v) && v >= 0 && v <= 11;

/** 外から来た12キーの設定を、使える値に直す。形の違う項目は既定の値にする */
export function normalizeTwelve(v: unknown): TwelveSetting {
  const d = DEFAULT_TWELVE;
  if (!v || typeof v !== 'object') return structuredClone(d);
  const o = v as Partial<Record<keyof TwelveSetting, unknown>>;
  const custom = Array.isArray(o.custom) && o.custom.length === 12 && o.custom.every(isPc) && new Set(o.custom).size === 12 ? [...o.custom] : [...d.custom];
  return {
    enabled: typeof o.enabled === 'boolean' ? o.enabled : d.enabled,
    order: TWELVE_ORDERS.includes(o.order as TwelveOrder) ? (o.order as TwelveOrder) : d.order,
    start: o.start === null ? null : isPc(o.start) ? o.start : d.start,
    custom,
    repeat: isNum(o.repeat) ? clamp(Math.round(o.repeat), TWELVE_REPEAT.min, TWELVE_REPEAT.max) : d.repeat,
    countInEvery: COUNT_IN_EVERY.includes(o.countInEvery as CountInEvery) ? (o.countInEvery as CountInEvery) : d.countInEvery,
    atEnd: o.atEnd === 'stop' || o.atEnd === 'loop' ? o.atEnd : d.atEnd,
  };
}

/** 12キー練習の設定（覚えていなければ既定） */
export const twelveOf = (s: PracticeSettings): TwelveSetting => normalizeTwelve(s.twelve);

/** 外から来た音域を、使える値に直す（逆なら入れ替え、鍵盤の外は端へ。同じ音・形違いは既定） */
export function normalizeRange(v: unknown): RangeSetting {
  const o = v as Partial<Record<keyof RangeSetting, unknown>> | null | undefined;
  if (!o || !isNum(o.low) || !isNum(o.high)) return { ...DEFAULT_RANGE };
  const a = clamp(Math.round(o.low), RANGE_LIMIT.min, RANGE_LIMIT.max);
  const b = clamp(Math.round(o.high), RANGE_LIMIT.min, RANGE_LIMIT.max);
  if (a === b) return { ...DEFAULT_RANGE };
  return { low: Math.min(a, b), high: Math.max(a, b) };
}

/**
 * 外から来た値（localStorage・画面の入力）を、使える設定に直す。範囲の外は端に寄せ、形の違う項目は base の値にする。
 * 項目がなければ base のまま（古い版で覚えた値に項目が足りなくても読める）。
 */
export function normalizePractice(v: unknown, base: PracticeSettings): PracticeSettings {
  if (!v || typeof v !== 'object') return copy(base);
  const o = v as Partial<Record<keyof PracticeSettings, unknown>>;
  return {
    bpm: isNum(o.bpm) ? clamp(Math.round(o.bpm), BPM_RANGE.min, BPM_RANGE.max) : base.bpm,
    swing: o.swing === null ? null : isNum(o.swing) ? clamp(Math.round(o.swing * 100) / 100, SWING_RANGE.min, SWING_RANGE.max) : base.swing,
    metronome: typeof o.metronome === 'boolean' ? o.metronome : base.metronome,
    countIn: o.countIn === 0 || o.countIn === 1 || o.countIn === 2 ? o.countIn : base.countIn,
    loop: normalizeLoop(o.loop, base.loop),
    transpose: normalizeTranspose(o.transpose, base.transpose),
    ...(o.twelve !== undefined ? { twelve: normalizeTwelve(o.twelve) } : base.twelve && { twelve: normalizeTwelve(base.twelve) }),
  };
}

function readJson(storage: SettingsStorage | undefined, key: string): unknown {
  try {
    const raw = storage?.getItem(key);
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined; // 壊れている・読めない：覚えていないのと同じに扱う
  }
}

function writeJson(storage: SettingsStorage | undefined, key: string, value: unknown) {
  try {
    storage?.setItem(key, JSON.stringify(value));
  } catch {
    // 覚えておけなくても、今の画面の設定は使える（プライベートブラウズ・容量オーバー）
  }
}

/** PRACTICE_KEY の中身：古い順の { id, s } の列（使い直したものは後ろへ） */
type Remembered = { id: string; s: unknown }[];
function readRemembered(storage: SettingsStorage | undefined): Remembered {
  const v = readJson(storage, PRACTICE_KEY);
  return Array.isArray(v) ? v.filter((x): x is Remembered[number] => !!x && typeof x === 'object' && typeof x.id === 'string') : [];
}

/** 既定に覚える項目（ループ・移調はフレーズごとのものなので覚えない） */
const DEFAULT_FIELDS = ['bpm', 'swing', 'metronome', 'countIn'] as const;

/** 既定の練習設定（設定画面で決めたもの。なければ DEFAULT_PRACTICE） */
export function loadDefaults(storage: SettingsStorage | undefined = local()): PracticeSettings {
  const v = readJson(storage, PRACTICE_DEFAULTS_KEY);
  const picked = v && typeof v === 'object' ? Object.fromEntries(DEFAULT_FIELDS.filter((k) => k in v).map((k) => [k, (v as Record<string, unknown>)[k]])) : {};
  return normalizePractice(picked, DEFAULT_PRACTICE);
}

/** そのフレーズで最後に使った設定。なければ既定の練習設定 */
export function loadPractice(phraseId: string, storage: SettingsStorage | undefined = local()): PracticeSettings {
  const hit = readRemembered(storage).find((x) => x.id === phraseId);
  const defaults = loadDefaults(storage);
  return hit ? normalizePractice(hit.s, defaults) : defaults;
}

/** そのフレーズの設定を覚える（直近 PRACTICE_MAX 件まで。古いものから捨てる） */
export function savePractice(phraseId: string, settings: PracticeSettings, storage: SettingsStorage | undefined = local()): void {
  const list = readRemembered(storage).filter((x) => x.id !== phraseId);
  list.push({ id: phraseId, s: normalizePractice(settings, DEFAULT_PRACTICE) });
  writeJson(storage, PRACTICE_KEY, list.slice(-PRACTICE_MAX));
}

/** 既定の練習設定を覚える（BPM・Swing・メトロノーム・カウントインだけ） */
export function saveDefaults(settings: PracticeSettings, storage: SettingsStorage | undefined = local()): void {
  const s = normalizePractice(settings, DEFAULT_PRACTICE);
  writeJson(storage, PRACTICE_DEFAULTS_KEY, Object.fromEntries(DEFAULT_FIELDS.map((k) => [k, s[k]])));
}

/** 端末の音域（O1。覚えていなければ E2〜B♭4） */
export function loadRange(storage: SettingsStorage | undefined = local()): RangeSetting {
  return normalizeRange(readJson(storage, RANGE_KEY));
}

/** 端末の音域を覚える */
export function saveRange(range: RangeSetting, storage: SettingsStorage | undefined = local()): void {
  writeJson(storage, RANGE_KEY, normalizeRange(range));
}
