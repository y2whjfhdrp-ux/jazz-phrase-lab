// 再生の設定を端末に覚える（Phase 3設計§3.3、判断点2）。約束はH0、中身はP2。
// 読めない・壊れた値は投げずに既定へ戻す（覚えておけなくても練習はできるように）。
// - フレーズごとの「最後に使った設定」：localStorage の PRACTICE_KEY に、フレーズのidごと。直近 PRACTICE_MAX 件まで
// - 既定の練習設定：設定画面で決める。まだ練習したことのないフレーズを開いたときに使う
// - どちらも同期しない。保存データ（phrases）の形は変えない（BPMを変えただけで競合が出ないように）
import { KeyName } from '../core/model/score';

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
  return {
    key,
    semitones: isNum(o.semitones) ? clamp(Math.round(o.semitones), -11, 11) : base.semitones,
    octave: isNum(o.octave) ? clamp(Math.round(o.octave), -2, 2) : base.octave,
  };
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
