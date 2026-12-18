// コード進行をローマ数字の列にする（Phase 5 C2、設計§5.2）。要件§8.1の「分類用コード進行の正規化キー」にあたる。
// 例：基準キーF の G-7 C7(♭9) F△9 → 「II-7 V7 I△7」。キーが違っても同じ進行なら同じ列になる。
// 決まり（2026-12-18 了解の①〜④）：
// - 書き方はアプリのコードネームと同じ（- △ ø °）。ローマ数字はいつも大文字。
// - 基準キーの主音から、長音階を基準に「音名で」数える（短調でも。C から E♭ は ♭III、F♯ は ♯IV、G♭ は ♭V）。
// - 分数コードは分子だけ。N.C. は数えない。同じものが続いたら1つ。テンションは4和音までの形にそろえる（G7(♭9)・G13 → V7）。
// - 基準キーが未設定なら、最初の調号の長調で数える（from: 'signature'）。
// 画面を知らない計算だけ。アナライズのディグリー表示（FR-AN-05）でもこのまま使う。
import type { ChordEvent, KeyName, Score } from '../model/score';

type Note = { step: ChordEvent['root']['step']; alter: number };

const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;
/** 長音階の各度の半音の数（主音から） */
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
const SIGN: Record<number, string> = { [-2]: '𝄫', [-1]: '♭', 0: '', 1: '♯', 2: '𝄪' };

/** 調号（♭7＝-7〜♯7＝7）の長調の主音 */
const SIGNATURE_TONIC: Note[] = [
  { step: 'C', alter: -1 },
  { step: 'G', alter: -1 },
  { step: 'D', alter: -1 },
  { step: 'A', alter: -1 },
  { step: 'E', alter: -1 },
  { step: 'B', alter: -1 },
  { step: 'F', alter: 0 },
  { step: 'C', alter: 0 },
  { step: 'G', alter: 0 },
  { step: 'D', alter: 0 },
  { step: 'A', alter: 0 },
  { step: 'E', alter: 0 },
  { step: 'B', alter: 0 },
  { step: 'F', alter: 1 },
  { step: 'C', alter: 1 },
];

/** 主音から見た度数（例：♭III、♯IV） */
export function romanDegree(root: Note, tonic: Note): string {
  const deg = (STEPS.indexOf(root.step) - STEPS.indexOf(tonic.step) + 7) % 7;
  const want = (PC[tonic.step]! + tonic.alter + MAJOR[deg]!) % 12;
  const got = PC[root.step]! + root.alter;
  // -6〜+5 の範囲にそろえた差（重嬰・重変までを想定）
  const diff = ((((got - want) % 12) + 18) % 12) - 6;
  return (SIGN[diff] ?? (diff > 0 ? '♯'.repeat(diff) : '♭'.repeat(-diff))) + NUMERALS[deg]!;
}

/** 種類を4和音までの形の書き方にする（テンションは落とす） */
function quality(c: ChordEvent): string {
  const hidden = (v: number, type: string) => (c.degrees ?? []).some((d) => d.value === v && d.type === type);
  const k = c.kind;
  if (k === 'dominant' && hidden(4, 'add') && hidden(3, 'subtract')) return '7sus4';
  if (k === 'dominant' || k.startsWith('dominant-')) return '7';
  if (k === 'major-seventh' || k === 'major-ninth' || k === 'major-11th' || k === 'major-13th') return '△7';
  if (k === 'minor-seventh' || k === 'minor-ninth' || k === 'minor-11th' || k === 'minor-13th') return '-7';
  const SIMPLE: Record<string, string> = {
    major: '',
    minor: '-',
    augmented: '+',
    diminished: '°',
    'major-sixth': '6',
    'minor-sixth': '-6',
    'half-diminished': 'ø7',
    'diminished-seventh': '°7',
    'augmented-seventh': '+7',
    'major-minor': '-△7',
    'suspended-fourth': 'sus4',
    'suspended-second': 'sus2',
    power: '5',
  };
  return SIMPLE[k] ?? '';
}

/** 1つのコードのローマ数字（N.C. は null） */
export function romanChord(c: ChordEvent, tonic: Note): string | null {
  if (c.kind === 'none') return null;
  return romanDegree(c.root, tonic) + quality(c);
}

export interface RomanKey {
  /** ローマ数字の列（空白で区切る）。コードがなければ空 */
  text: string;
  /** 数えた主音：基準キーから・基準キーが未設定なので最初の調号の長調から */
  from: 'reference' | 'signature';
}

/** 数える主音（基準キー、なければ最初の調号の長調） */
export function tonicOf(score: Score): { tonic: Note; from: RomanKey['from'] } {
  const ref: KeyName | null = score.referenceKey;
  if (ref) return { tonic: ref.tonic, from: 'reference' };
  const fifths = score.keys[0]?.fifths ?? 0;
  return { tonic: SIGNATURE_TONIC[fifths + 7] ?? SIGNATURE_TONIC[7]!, from: 'signature' };
}

/** 楽譜のコードをローマ数字の列にする */
export function romanOf(score: Score): RomanKey {
  const { tonic, from } = tonicOf(score);
  const out: string[] = [];
  for (const c of [...score.chords].sort((a, b) => a.at - b.at)) {
    const r = romanChord(c, tonic);
    if (r !== null && out[out.length - 1] !== r) out.push(r);
  }
  return { text: out.join(' '), from };
}
