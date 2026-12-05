// コードネームの表示用の文字（例：C△7、D-7、G7(♭9)、F/A）。
// 正本はMusicXMLの<harmony>と同じ形（kind・kindAttrs・degrees・bass）。文字からの読み取りはA4。
import type { ChordEvent } from '../core/model/score';

const ALTER: Record<number, string> = { [-2]: '𝄫', [-1]: '♭', 0: '', 1: '♯', 2: '𝄪' };

/** kindAttrs.text がないときの書き方（ジャズでよく使う書き方） */
const DEFAULT: Record<string, string> = {
  major: '',
  minor: '-',
  augmented: '+',
  diminished: '°',
  dominant: '7',
  'major-seventh': '△7',
  'minor-seventh': '-7',
  'diminished-seventh': '°7',
  'augmented-seventh': '+7',
  'half-diminished': 'ø7',
  'major-minor': '-△7',
  'major-sixth': '6',
  'minor-sixth': '-6',
  'dominant-ninth': '9',
  'major-ninth': '△9',
  'minor-ninth': '-9',
  'dominant-11th': '11',
  'major-11th': '△11',
  'minor-11th': '-11',
  'dominant-13th': '13',
  'major-13th': '△13',
  'minor-13th': '-13',
  'suspended-second': 'sus2',
  'suspended-fourth': 'sus4',
  power: '5',
  none: 'N.C.',
};

/** use-symbols="yes" のときに文字の前に付ける記号 */
function symbolFor(kind: string): string {
  if (kind === 'half-diminished') return 'ø';
  if (kind.startsWith('major-minor')) return '-△';
  if (kind.startsWith('major') && kind !== 'major-sixth' && kind !== 'major') return '△';
  if (kind.startsWith('minor')) return '-';
  if (kind.startsWith('augmented')) return '+';
  if (kind.startsWith('diminished')) return '°';
  return '';
}

function suffix(c: ChordEvent): string {
  const text = c.kindAttrs?.['text'];
  if (text === undefined) return DEFAULT[c.kind] ?? '';
  // MuseScoreは sus4 を text="4" と書き出すことがある
  if (c.kind.startsWith('suspended') && !text.startsWith('sus')) return `sus${text}`;
  if (c.kindAttrs?.['use-symbols'] === 'yes') {
    const sym = symbolFor(c.kind);
    // 「m7b5」のような文字がすでに記号の意味を含むときは足さない
    return sym && !text.startsWith(sym) ? sym + text : text;
  }
  return text.replace(/b(?=\d)/g, '♭').replace(/#(?=\d)/g, '♯');
}

function degreesText(c: ChordEvent): string {
  const parts = (c.degrees ?? [])
    .filter((d) => !d.hidden)
    .map((d) => (d.type === 'subtract' ? `no${d.value}` : `${ALTER[d.alter] ?? ''}${d.value}`));
  return parts.length ? `(${parts.join(',')})` : '';
}

export function chordText(c: ChordEvent): string {
  if (c.kind === 'none') return 'N.C.';
  const root = c.root.step + (ALTER[c.root.alter] ?? '');
  const bass = c.bass ? `/${c.bass.step}${ALTER[c.bass.alter] ?? ''}` : '';
  return root + suffix(c) + degreesText(c) + bass;
}

/**
 * E2：楽譜に描くときだけ、記号（♭・♯・△など）の後ろに「文字として描いて」という見えない印（U+FE0E）を付ける。
 * iPadのダークモードで、記号だけが色に従わず黒く描かれていたため（2026-12-06 iPad確認2-2）。
 * 入力欄や保存データには付けない。
 */
export const TEXT_STYLE = '\uFE0E';
export const forDrawing = (text: string) => text.replace(/[♭♯△𝄫𝄪°ø](?!\uFE0E)/gu, (m) => m + TEXT_STYLE);
/** 描いた文字から見えない印を外す（テストや照合用） */
export const withoutTextStyle = (text: string) => text.replaceAll(TEXT_STYLE, '');
