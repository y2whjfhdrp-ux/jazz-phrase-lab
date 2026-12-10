// Phase 5 M1：習熟度の計算（設計§4.1、FR-LIB-06）。画面を持たない部品。
// 習熟度はフレーズのメタデータ meta.mastery に持つ（Q0）。キーは主音のピッチクラス "0"〜"11"（Cが0、12キー練習の TwelveSegment.pc と同じ）、
// 値は learning（練習中）／mastered（習得済み）。書いていないキーは未習得。
// 決まったこと（2026-12-10 守谷さん了解）：
//  - ボタンは4度圏の順 C F B♭ E♭ … G で固定（判断点1）
//  - 「旋律を変えた」は高さ・長さ・位置・タイ・休符・前打音の変化だけ。異名同音の綴り直し・コード・アーティキュレーションは数えない（判断点3）
import type { KeyName, Score } from '../core/model/score';
import { midi } from '../core/transpose/spell';
import type { Mastery, Meta } from '../storage/types';
import { keyLabel } from './transpose-view';
import { keyOf } from './twelve';

/** 未習得（書いていない）・練習中・習得済み */
export type Level = 'none' | 'learning' | 'mastered';

export const LEVEL_LABEL: Record<Level, string> = { none: '未習得', learning: '練習中', mastered: '習得済み' };

/** ボタンの並び：4度圏（C F B♭ E♭ A♭ D♭ G♭ B E A D G） */
export const MASTERY_ORDER: readonly number[] = Array.from({ length: 12 }, (_, i) => (i * 5) % 12);

const mod12 = (n: number) => ((n % 12) + 12) % 12;

/** 12キーの名前（ピッチクラスの順）。フレーズの基準キーの長短に合わせる（短調は「Cm」） */
export function masteryLabels(mode: KeyName['mode']): string[] {
  return Array.from({ length: 12 }, (_, pc) => keyLabel(keyOf(pc, mode)));
}

export function levelOf(m: Mastery | undefined, pc: number): Level {
  return m?.[String(mod12(pc))] ?? 'none';
}

/** 1タップの変化：未習得→練習中→習得済み→未習得 */
export function cycleLevel(l: Level): Level {
  return l === 'none' ? 'learning' : l === 'learning' ? 'mastered' : 'none';
}

/** 1つのキーの習熟度を変えた新しい Meta（元は変えない）。未習得はキーを消し、空になったら mastery ごと消す */
export function withLevel(meta: Meta, pc: number, level: Level): Meta {
  const next: Mastery = { ...meta.mastery };
  const key = String(mod12(pc));
  if (level === 'none') delete next[key];
  else next[key] = level;
  const { mastery: _, ...rest } = meta;
  return Object.keys(next).length > 0 ? { ...rest, mastery: next } : rest;
}

/** 習熟度を全部「未習得」に戻した新しい Meta（他のメタデータは残す） */
export function resetMastery(meta: Meta): Meta {
  const { mastery: _, ...rest } = meta;
  return rest;
}

/** 1つでも練習中・習得済みがあるか */
export const hasMastery = (m: Mastery | undefined) => !!m && Object.keys(m).length > 0;

export function masteryCounts(m: Mastery | undefined): { mastered: number; learning: number } {
  let mastered = 0;
  let learning = 0;
  for (const v of Object.values(m ?? {})) {
    if (v === 'mastered') mastered++;
    else if (v === 'learning') learning++;
  }
  return { mastered, learning };
}

/** 一覧の絞り込み：まだ1つもない・練習中がある・全部習得済み（12キー） */
export type MasteryFilter = 'none' | 'learning' | 'complete';
export const MASTERY_FILTERS: MasteryFilter[] = ['none', 'learning', 'complete'];
export const MASTERY_FILTER_LABEL: Record<MasteryFilter, string> = { none: 'まだない', learning: '練習中がある', complete: '全部習得済み' };

export function matchesMastery(m: Mastery | undefined, f: MasteryFilter): boolean {
  const c = masteryCounts(m);
  switch (f) {
    case 'none':
      return c.mastered + c.learning === 0;
    case 'learning':
      return c.learning > 0;
    case 'complete':
      return c.mastered === 12;
  }
}

/** 旋律の比べるための形（高さはMIDIの番号なので異名同音は同じ。音のidは含めない） */
function melodyKey(s: Score): string {
  return s.events
    .map((e) => {
      const tie = e.tie ? `${e.tie.stop ? '<' : ''}${e.tie.start ? '>' : ''}` : '';
      const graces = (e.graces ?? []).map((g) => midi(g.pitch)).join('.');
      return `${e.at}+${e.len}:${e.rest || !e.pitch ? 'r' : midi(e.pitch)}${tie}${graces ? `g${graces}` : ''}`;
    })
    .join(' ');
}

/** 旋律（音符の高さ・長さ・位置・タイ）が変わったか */
export function melodyChanged(a: Score, b: Score): boolean {
  if (a.events === b.events) return false;
  return melodyKey(a) !== melodyKey(b);
}
