// 12キー練習の芯（Phase 5 R1、設計§2）。画面を持たない計算の部品。画面（TwelveControls.tsx）はR2。
// - 設定（practice/settings.ts の TwelveSetting）から「キーの並び」を作る（ランダムは乱数の種を受け取れる形）
// - 各キー・各反復の区切りとカウントインの有無を並べた「セグメントの列」を、予定係（core/timeline/schedule.ts）に1つずつ渡す
// - 移調は1キーずつ先回り（判断：iPadでは移調に1回最大約356 msかかるため）。最初のキーだけをその場で計算して鳴らし始め、
//   あるキーが鳴り始めたら（予定係がそのキーを受け取ったら）、次のキーを裏で用意する。間に合わなければその場で計算する
// - 再生中の変更（反復回数・カウントイン）は次のキーの頭から。順番を変えたときは画面の側で止める（R2）
// 2026-12-10 了解の判断点：鳴らす範囲はループの範囲指定があればその範囲（なければ全体）／手動オクターブの移調は近い方（−5〜＋6半音）／
// キーの名前は調号の少ない方（6個どうしはG♭・E♭m）／任意の順は開始キーの所から一周
import type { KeyName, Score } from '../core/model/score';
import type { ScheduleSegment, SegmentSource } from '../core/timeline/schedule';
import { intervalBetween, referenceKeyOf, transposeScore } from '../core/transpose';
import { defaultTonic, pc as pitchClass } from '../core/transpose/spell';
import type { PlayOptions } from '../audio/types';
import { loopRange, playOptions } from './play';
import { twelveOf, type CountInEvery, type PracticeSettings, type TwelveSetting } from './settings';

/** 覚えておくセグメントの数（画面と記録は今のものしか使わない） */
const KEEP = 64;
const mod12 = (n: number) => ((n % 12) + 12) % 12;
const STEP: Partial<Record<TwelveSetting['order'], number>> = { up: 1, down: 11, fourths: 5, fifths: 7 };

/** 種から決まる 0〜1 の数（mulberry32。audio/player.ts と同じ作り） */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** ランダムの一巡（12キーを1回ずつ）。avoidFirst（前の一巡の最後のキー）は最初に置かない */
export function randomOrder(rnd: () => number, avoidFirst?: number): number[] {
  const o = Array.from({ length: 12 }, (_, i) => i);
  for (let i = 11; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [o[i], o[j]] = [o[j]!, o[i]!];
  }
  if (avoidFirst !== undefined && o[0] === avoidFirst) {
    // 最初を、ほかのどれか（ランダムに選ぶ）と入れ替える
    const j = 1 + Math.floor(rnd() * 11);
    [o[0], o[j]] = [o[j]!, o[0]!];
  }
  return o;
}

/** 一巡のキーの並び（主音のピッチクラス 0〜11）。basePc はフレーズの基準キー。prevLast はランダムの2巡目から */
export function keyOrder(setting: TwelveSetting, basePc: number, rnd: () => number = Math.random, prevLast?: number): number[] {
  const start = mod12(setting.start ?? basePc);
  if (setting.order === 'random') return randomOrder(rnd, prevLast);
  if (setting.order === 'custom') {
    const i = Math.max(0, setting.custom.indexOf(start));
    return [...setting.custom.slice(i), ...setting.custom.slice(0, i)];
  }
  const step = STEP[setting.order]!;
  return Array.from({ length: 12 }, (_, k) => mod12(start + k * step));
}

/** そのセグメントの前に入れるカウントインの小節数 */
export function countInFor(every: CountInEvery, bars: 0 | 1 | 2, first: boolean, rep: number): 0 | 1 | 2 {
  if (!bars) return 0;
  if (every === 'repeat') return bars;
  if (every === 'key') return rep === 0 ? bars : 0;
  return first ? bars : 0;
}

/** 主音のピッチクラスと長短からキーの名前（調号の少ない方。6個どうしは G♭・E♭m） */
export function keyOf(pc: number, mode: KeyName['mode']): KeyName {
  const t = defaultTonic(pc, mode);
  return { tonic: { step: t.step as KeyName['tonic']['step'], alter: t.alter }, mode };
}

/** フレーズの基準キーの主音（ピッチクラス）と長短 */
export function baseKeyOf(score: Score): { pc: number; key: KeyName } {
  const key = referenceKeyOf(score).key;
  return { pc: pitchClass(key.tonic), key };
}

/**
 * 主音が pc のキーへ移調した楽譜（手動オクターブ：元のキーから近い方へ。−5〜＋6半音）。
 * 基準キーと同じなら元の楽譜をそのまま返す。オクターブの自動調整（O1）はR2で差し替える
 */
export function transposeTo(score: Score, pc: number, octave = 0): Score {
  const base = baseKeyOf(score);
  if (base.pc === mod12(pc) && !octave) return score;
  const target = keyOf(pc, base.key.mode);
  return transposeScore(score, { interval: intervalBetween(base.key, target), octave }).score;
}

/** 1つのセグメント（1キー×1反復）の中身。画面（R2）の「4/12 E♭（2回目）」と練習の記録（M2）に使う */
export interface TwelveSegment {
  /** 通し番号（0から） */
  index: number;
  /** 何巡目か（0から。「最初から繰り返す」のとき） */
  cycle: number;
  /** 一巡の中で何番目のキーか（0〜11） */
  keyIndex: number;
  /** 主音のピッチクラス */
  pc: number;
  key: KeyName;
  /** そのキーの何回目か（0から） */
  rep: number;
  /** そのキーを何回鳴らすか */
  repeats: number;
  countIn: 0 | 1 | 2;
}

export interface TwelveRunOptions {
  /** 正本の楽譜（移調は常にここから） */
  score: Score;
  setting: TwelveSetting;
  /** カウントインの小節数（練習の設定の countIn） */
  countIn: 0 | 1 | 2;
  /** ランダムの乱数の種（テスト用。省略なら毎回違う） */
  seed?: number;
  /** キーの楽譜を作る（省略なら transposeTo）。R2がオクターブの自動調整（O1）を入れる */
  scoreFor?: (pc: number) => Score;
  /** 裏で計算する仕組み（省略なら setTimeout 0）。テストで差し替える */
  defer?: (fn: () => void) => void;
}

/**
 * 12キー練習の1回の再生。予定係に渡す口（SegmentSource）。
 * 予定係は at(i) を「セグメント i の最初の小節を作るとき（鳴る約0.2秒前）」に1回呼ぶ
 */
export class TwelveRun implements SegmentSource {
  readonly base: { pc: number; key: KeyName };
  private setting: TwelveSetting;
  private countIn: 0 | 1 | 2;
  private readonly rnd: () => number;
  private readonly scoreFor: (pc: number) => Score;
  private readonly defer: (fn: () => void) => void;
  /** 巡ごとのキーの並び */
  private cycles: number[][] = [];
  /** 作ったセグメント（通し番号 → 中身）。「最初から繰り返す」で長く鳴らしても増え続けないよう、古いものは捨てる */
  private segs = new Map<number, TwelveSegment & { out: ScheduleSegment }>();
  private segCount = 0;
  /** 用意した楽譜（キーの通し番号 → 楽譜）。古いものは捨てる */
  private ready = new Map<number, Score>();
  private disposed = false;

  constructor(private readonly opts: TwelveRunOptions) {
    this.base = baseKeyOf(opts.score);
    this.setting = opts.setting;
    this.countIn = opts.countIn;
    this.rnd = opts.seed !== undefined ? seededRandom(opts.seed) : Math.random;
    this.scoreFor = opts.scoreFor ?? ((pc) => transposeTo(opts.score, pc));
    this.defer = opts.defer ?? ((fn) => void setTimeout(fn, 0));
  }

  /** 再生中の変更。反復回数・カウントインは次のキーの頭から（順番・開始キーは変えない：変えるときは止めてから） */
  update(setting: TwelveSetting, countIn: 0 | 1 | 2 = this.countIn): void {
    this.setting = { ...this.setting, repeat: setting.repeat, countInEvery: setting.countInEvery, atEnd: setting.atEnd };
    this.countIn = countIn;
  }

  /** 止めたら呼ぶ（裏の用意をやめる） */
  dispose(): void {
    this.disposed = true;
    this.ready.clear();
  }

  /** セグメント i の中身（まだ作っていなければ undefined） */
  segment(i: number): TwelveSegment | undefined {
    const s = this.segs.get(i);
    if (!s) return undefined;
    const { out: _out, ...info } = s;
    return info;
  }

  at(i: number): ScheduleSegment | null {
    while (this.segCount <= i) if (!this.addKey()) return null;
    return this.segs.get(i)?.out ?? null;
  }

  /** k番目（通し）のキーの主音。一巡を超えたら次の並びを作る（止めるなら null） */
  private keyAt(k: number): { pc: number; cycle: number; keyIndex: number } | null {
    const cycle = Math.floor(k / 12);
    if (cycle > 0 && this.setting.atEnd === 'stop') return null;
    while (this.cycles.length <= cycle) {
      const prevLast = this.cycles.at(-1)?.[11];
      this.cycles.push(keyOrder(this.setting, this.base.pc, this.rnd, prevLast));
    }
    return { pc: this.cycles[cycle]![k % 12]!, cycle, keyIndex: k % 12 };
  }

  private keyCount = 0;

  /** 次のキーの全反復を足す。楽譜は用意済みならそれを、なければその場で計算する。そして次のキーを裏で用意する */
  private addKey(): boolean {
    const k = this.keyCount;
    const at = this.keyAt(k);
    if (!at) return false;
    const score = this.ready.get(k) ?? this.scoreFor(at.pc);
    this.ready.delete(k);
    const repeats = this.setting.repeat;
    const key = keyOf(at.pc, this.base.key.mode);
    for (let rep = 0; rep < repeats; rep++) {
      const index = this.segCount++;
      const countIn = countInFor(this.setting.countInEvery, this.countIn, index === 0, rep);
      const out: ScheduleSegment = { score, countIn, joinNext: rep < repeats - 1 };
      this.segs.set(index, { index, cycle: at.cycle, keyIndex: at.keyIndex, pc: at.pc, key, rep, repeats, countIn, out });
    }
    for (const old of this.segs.keys()) if (old < this.segCount - KEEP) this.segs.delete(old);
    this.keyCount++;
    this.prepare(k + 1, score, at.pc);
    return true;
  }

  /** k番目のキーを裏で用意する（同じキーが続くことはないが、念のため同じ主音なら同じ楽譜を使う） */
  private prepare(k: number, prevScore: Score, prevPc: number) {
    const at = this.keyAt(k);
    if (!at) return;
    if (at.pc === prevPc) {
      this.ready.set(k, prevScore);
      return;
    }
    this.defer(() => {
      if (this.disposed || this.ready.has(k) || this.keyCount > k) return;
      this.ready.set(k, this.scoreFor(at.pc));
    });
  }
}

/** 練習の設定から、12キー練習の1回の再生を作る（R2が使う。scoreFor はオクターブの自動調整を入れるとき） */
export function twelveRun(score: Score, s: PracticeSettings, extra: Pick<TwelveRunOptions, 'seed' | 'scoreFor' | 'defer'> = {}): TwelveRun {
  return new TwelveRun({ score, setting: twelveOf(s), countIn: s.countIn, ...extra });
}

/**
 * 12キー練習の再生の設定（判断点1）：小節の範囲を指定したループがあれば、その範囲を各キーで鳴らす。なければ全体。
 * 途中の位置からは始めない。カウントインはセグメントごと（TwelveRun が決める）
 */
export function twelvePlayOptions(score: Score, s: PracticeSettings, run: TwelveRun): PlayOptions {
  const { countIn: _countIn, loop: _loop, ...base } = playOptions(score, s, 'practice');
  return { ...base, loop: s.loop.kind === 'range' ? loopRange(score, s.loop) : null, segments: run };
}
