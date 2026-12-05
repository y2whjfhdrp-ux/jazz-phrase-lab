// C3 右パネル・下のシートに出す「今どこを選んでいるか」の文。画面に頼らないのでテストしやすい。
import type { Selection } from '../core/edit/types';
import type { NoteEvent, Pitch, Score } from '../core/model/score';
import { chordText } from '../render/chord-text';

const ACC: Record<number, string> = { [-2]: '𝄫', [-1]: '♭', 0: '', 1: '♯', 2: '𝄪' };
const LEN_NAME: Record<number, string> = {
  3840: '全音符', 2880: '付点2分', 1920: '2分', 1440: '付点4分', 960: '4分', 720: '付点8分',
  480: '8分', 360: '付点16分', 240: '16分', 120: '32分',
};

export const pitchName = (p: Pitch) => `${p.step}${ACC[p.alter] ?? ''}${p.octave}`;

/** Tick → 「3小節 2拍」。弱起の小節は「弱起」、小節番号は弱起を数えずに1から */
export function placeName(score: Score, at: number): string {
  const ms = score.measures;
  let i = ms.findIndex((m) => at >= m.at && at < m.at + m.len);
  if (i < 0) i = ms.length - 1;
  const m = ms[i]!;
  const den = Number(m.time.split('/')[1]);
  const beatLen = 3840 / den;
  // 弱起の小節は小節の終わりに寄せて拍を数える（4/4の弱起1拍なら4拍目）
  const start = m.pickup ? m.at + m.len - (3840 * Number(m.time.split('/')[0])) / den : m.at;
  const beat = Math.round(((at - start) / beatLen + 1) * 100) / 100;
  const pickupFirst = ms[0]?.pickup ? 1 : 0;
  const bar = m.pickup ? '弱起' : `${i + 1 - pickupFirst}小節`;
  return `${bar} ${beat}拍`;
}

/** 鳴る長さ（タイでつながった片を合わせる） */
function soundingLen(score: Score, e: NoteEvent): number {
  let len = e.len;
  let i = score.events.indexOf(e);
  while (score.events[i]?.tie?.start && score.events[i + 1]) {
    i++;
    len += score.events[i]!.len;
  }
  return len;
}

export interface SelectionInfo {
  /** 見出し（「選んだ音」など） */
  title: string;
  /** 1行ずつ（「E4・4分」「2小節 3拍」） */
  lines: string[];
}

export function describeSelection(score: Score, sel: Selection): SelectionInfo {
  if (sel.kind === 'cursor') return { title: '入力カーソル', lines: [placeName(score, sel.at)] };
  if (sel.kind === 'range') {
    return { title: '選んだ区間', lines: [`${placeName(score, sel.from)} から`, `${placeName(score, sel.to)} の前まで`] };
  }
  const lines: string[] = [];
  for (const id of sel.ids) {
    const e = score.events.find((x) => x.id === id);
    if (e) {
      const len = soundingLen(score, e);
      const what = e.rest ? '休符' : pitchName(e.pitch!);
      // 連符の音は「3連8分」（E1：小数の拍数が出ていたのを直した）
      const t = e.tuplet;
      const unit = t ? Math.round((e.len * t.actual) / t.normal) : 0;
      const lenName = t ? `${t.actual}連${LEN_NAME[unit] ?? ''}` : (LEN_NAME[len] ?? `${Math.round((len / 960) * 100) / 100}拍分`);
      lines.push(`${what}・${lenName}（${placeName(score, e.at)}）`);
      continue;
    }
    const owner = score.events.find((x) => x.graces?.some((g) => g.id === id));
    const g = owner?.graces?.find((x) => x.id === id);
    if (owner && g) {
      lines.push(`前打音 ${pitchName(g.pitch)}（${placeName(score, owner.at)}）`);
      continue;
    }
    const c = score.chords.find((x) => x.id === id);
    if (c) lines.push(`コード ${chordText(c)}（${placeName(score, c.at)}）`);
  }
  return { title: sel.ids.length > 1 ? `選んだ音（${sel.ids.length}個）` : '選んだ音', lines };
}
