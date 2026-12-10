// 12キー練習の画面の芯（Phase 5 R2、設計§2.1）。画面（screens/practice/TwelveControls.tsx・PlayButton.tsx）から使う。
// - キーごとの楽譜：transposeView を使い、オクターブは練習タブの手動／自動（O1）、音部記号はヘ音記号の決まり（キーごと。判断点3）。
//   一時移調のキー・半音・綴りの手直しは使わない（キーは12キーの並びが決める。判断点2）
// - 鳴らす：TwelveRun（R1）を作って再生し、今の1回分（current）を覚える
// - 今のキー：Player.onSegment を受けて、鳴っているセグメントのキー・表示・楽譜を練習タブの状態（session.twelve）に入れる。
//   習熟度（M1）は session.twelve?.pc を読む（2026-12-10 M1と取り決め）
// 2026-12-10 了解の判断点：①練習タブは twelve ?? view ?? 正本を描く ②一時移調は使わず、オクターブは手動／自動 ③記号はキーごと ⑤iPadはE7
import type { Player, PlayOptions } from '../audio/types';
import type { Score } from '../core/model/score';
import type { PracticeSession } from './session';
import type { PracticeSettings, RangeSetting as PitchRange } from './settings';
import { twelveOf } from './settings';
import { keyLabel, transposeView } from './transpose-view';
import { keyOf, baseKeyOf, transposeTo, twelvePlayOptions, twelveRun, type TwelveRunOptions, type TwelveSegment } from './twelve';

/** 練習タブの状態に入れる「今鳴っているキー」 */
export interface TwelveNow {
  /** 主音のピッチクラス（0〜11、Cが0） */
  pc: number;
  /** 「4/12 E♭（2回目）」 */
  label: string;
  /** 今のキーの楽譜（練習タブはこれを描く） */
  score: Score;
}

/** 位置の表示：「4/12 E♭（2回目）」。反復1回なら回数なし、2巡目からは「2巡目 」を前に */
export function twelveLabel(s: TwelveSegment): string {
  const cycle = s.cycle > 0 ? `${s.cycle + 1}巡目 ` : '';
  const rep = s.repeats > 1 ? `（${s.rep + 1}回目）` : '';
  return `${cycle}${s.keyIndex + 1}/12 ${keyLabel(s.key)}${rep}`;
}

/** キーごとの楽譜を作る関数（同じキーは1回だけ計算して覚える） */
export function twelveScoreFor(score: Score, s: PracticeSettings, range: PitchRange): (pc: number) => Score {
  const cache = new Map<number, Score>();
  const base = baseKeyOf(score);
  const t = s.transpose;
  return (pc) => {
    const hit = cache.get(pc);
    if (hit) return hit;
    // 基準キーと同じなら移調しない（オクターブだけ動かす。手動0なら元の楽譜のまま）
    const target = pc === base.pc ? null : keyOf(pc, base.key.mode);
    const v = transposeView(score, { key: target, semitones: 0, octave: t.octave, ...(t.octaveMode ? { octaveMode: t.octaveMode } : {}) }, [], range);
    // 移調できないとき（とても高い・低い）は、オクターブを足さずに近い方へ移調する
    const out = v.ok ? (v.score ?? score) : transposeTo(score, pc);
    cache.set(pc, out);
    return out;
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * 再生中に設定が変わったとき：stop＝止める（オン・オフ、順番、開始キー、任意の順、ループ）、
 * live＝鳴らしたまま次のキーから（反復・カウントインの頻度・終わったら・カウントインの小節数）、none＝12キーとは関係ない
 */
export function twelveChange(prev: PracticeSettings, next: PracticeSettings): 'none' | 'live' | 'stop' {
  const a = twelveOf(prev);
  const b = twelveOf(next);
  if (a.enabled !== b.enabled || a.order !== b.order || a.start !== b.start || !same(a.custom, b.custom) || !same(prev.loop, next.loop)) return 'stop';
  if (a.repeat !== b.repeat || a.countInEvery !== b.countInEvery || a.atEnd !== b.atEnd || prev.countIn !== next.countIn) return 'live';
  return 'none';
}

/** 今の12キー練習の1回分（鳴っていなければ null） */
let current: { run: ReturnType<typeof twelveRun>; scoreFor: (pc: number) => Score } | null = null;

/** 12キー練習で鳴らす。play は editor の togglePlay（ボタンを押した流れの中で、何も待たずに呼ぶ：iPadの決まり） */
export function startTwelve(
  play: (p: { score: Score; options: PlayOptions }) => void,
  score: Score,
  s: PracticeSettings,
  range: PitchRange,
  extra: Pick<TwelveRunOptions, 'seed' | 'defer'> = {},
): void {
  const scoreFor = twelveScoreFor(score, s, range);
  const run = twelveRun(score, s, { ...extra, scoreFor });
  current = { run, scoreFor };
  // 渡す楽譜は小節の区切りにだけ使われる（移調しても小節は同じ）
  play({ score, options: twelvePlayOptions(score, s, run) });
}

/** 鳴らしたまま変える（反復・カウントイン。次のキーの頭から） */
export function updateTwelve(s: PracticeSettings): void {
  current?.run.update(twelveOf(s), s.countIn);
}

/** 12キー練習の1回分を忘れる（止まったとき） */
export function stopTwelve(): void {
  current = null;
}

/** 今の12キー練習の i 番目のセグメント（練習の記録 M2 が使う）。12キーで鳴っていなければ undefined */
export function twelveSegmentOf(i: number): TwelveSegment | undefined {
  return current?.run.segment(i);
}

/** 12キーで鳴っているか */
export function twelvePlaying(): boolean {
  return current !== null;
}

/** Player の onSegment を受けて、session.twelve に今のキーを入れる。止まったら null。返り値で受けるのをやめる */
export function bindTwelve(player: Player, session: PracticeSession): () => void {
  const off = player.onSegment((i) => {
    if (i === null) {
      stopTwelve();
      session.getState().setTwelve(null);
      return;
    }
    if (!current) return; // 12キーでない再生（ループの何回目か）
    const seg = current.run.segment(i);
    if (!seg) return;
    session.getState().setTwelve({ pc: seg.pc, label: twelveLabel(seg), score: current.scoreFor(seg.pc) });
  });
  // 受けるのをやめても twelve は消さない（iPadを回して部品が作り直されても、鳴っている間は今のキーを出し続ける）。
  // 止まったときの null と、練習タブを開き直したとき（open）に消える
  return off;
}
