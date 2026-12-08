// 練習の設定 → 再生の設定（PlayOptions）の読み替えと、画面で使う小さな計算（P2、Phase 3設計§3.2）。
import type { LoopRange, PlayOptions } from '../audio/types';
import type { Selection } from '../core/edit/types';
import { selectionSpan } from '../core/edit/selection';
import type { Score } from '../core/model/score';
import type { Meter } from '../core/model/tick';
import { beatTicks } from '../core/timeline/timeline';
import type { LoopSetting, PracticeSettings } from './settings';

/** ループの設定 → Tickの区間。小節が減っていたら、ある小節までに縮める */
export function loopRange(score: Score, loop: LoopSetting): LoopRange | null {
  const ms = score.measures;
  const last = ms.length - 1;
  if (loop.kind === 'off') return null;
  if (loop.kind === 'all') return { from: ms[0]!.at, to: ms[last]!.at + ms[last]!.len };
  const a = ms[Math.min(loop.fromMeasure, last)]!;
  const b = ms[Math.min(loop.toMeasure, last)]!;
  return { from: a.at, to: b.at + b.len };
}

/**
 * 再生の設定。練習タブはすべて使う。編集タブ（mode: 'edit'）は BPM・Swing・メトロノームだけで、
 * カウントイン・ループは使わない（編集中の確認なので、すぐ鳴って1回で終わるほうが便利。2026-12-09 了解）
 */
export function playOptions(score: Score, s: PracticeSettings, mode: 'practice' | 'edit'): PlayOptions {
  const base = { bpm: s.bpm, swing: s.swing, metronome: s.metronome };
  if (mode === 'edit') return { ...base, countIn: 0, loop: null };
  return { ...base, countIn: s.countIn, loop: loopRange(score, s.loop) };
}

/** 小節の呼び名（画面用）：弱起は「弱起」、ほかは1から */
export function measureLabels(score: Score): string[] {
  const pickupFirst = score.measures[0]?.pickup ? 1 : 0;
  return score.measures.map((m, i) => (m.pickup ? '弱起' : String(i + 1 - pickupFirst)));
}

/** 編集タブで選んだ区間を、それを含む小節の範囲にする。長さのない選択（カーソル・空）は null */
export function rangeFromSelection(score: Score, sel: Selection): LoopSetting | null {
  const span = selectionSpan(score, sel);
  if (!span || span.to <= span.from) return null;
  const ms = score.measures;
  const idx = (t: number) => {
    let i = 0;
    ms.forEach((m, k) => {
      if (m.at <= t) i = k;
    });
    return i;
  };
  return { kind: 'range', fromMeasure: idx(span.from), toMeasure: idx(span.to - 1) };
}

/** BPMの拍の単位（POC-06④。最初の通常の小節の拍子で決まり、曲の途中で変わらない） */
const UNIT_NAME: Record<number, string> = { 1920: '二分音符', 960: '四分音符', 1440: '付点四分音符', 480: '八分音符' };
export function beatUnitName(meter: Meter): string {
  return UNIT_NAME[beatTicks(meter)] ?? '四分音符';
}

/** そのフレーズのBPMの拍の単位 */
export function scoreBeatUnit(score: Score): string {
  const first = score.measures.find((m) => !m.pickup) ?? score.measures[0]!;
  return beatUnitName(first.time);
}
