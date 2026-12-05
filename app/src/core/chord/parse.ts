// A4 コードネームの文字を読み取って、正本の形（MusicXMLの<harmony>と同じ考え方）に直す。
// 例：「D-7」「Dm7」「C△7/E」「G7(♭9)」「G7b9」「Bø7」「F#m7b5」「C°7」「Csus4」「C6」「N.C.」
// 表示は render/chord-text.ts の chordText。読み取った結果を表示すると、打った文字と同じ書き方になる
// （G7b9 のように打ったものは G7(♭9) と、MuseScoreと同じ形にそろう）。
import type { ChordEvent } from '../model/score';

export type ChordBody = Omit<ChordEvent, 'id' | 'at'>;
export type ParseResult = { ok: true; chord: ChordBody } | { ok: false; message: string };

type Step = ChordEvent['root']['step'];
type Degree = NonNullable<ChordEvent['degrees']>[number];

/** 種類の書き方の一覧。sym：記号（△ - ø ° +）で書く種類。degrees：表示しない構成音（7sus4の4など） */
interface Quality {
  kind: string;
  sym?: string;
  degrees?: Degree[];
}
const hide = (value: number, type: string): Degree => ({ value, alter: 0, type, hidden: true });

const Q: Record<string, Quality> = {};
const def = (names: string[], q: Quality) => names.forEach((n) => (Q[n] = q));
def([''], { kind: 'major' });
def(['m', 'mi', 'min'], { kind: 'minor' });
def(['-'], { kind: 'minor', sym: '-' });
def(['aug'], { kind: 'augmented' });
def(['+'], { kind: 'augmented', sym: '+' });
def(['dim'], { kind: 'diminished' });
def(['°', 'o'], { kind: 'diminished', sym: '°' });
def(['7'], { kind: 'dominant' });
def(['9'], { kind: 'dominant-ninth' });
def(['11'], { kind: 'dominant-11th' });
def(['13'], { kind: 'dominant-13th' });
def(['maj', 'maj7', 'ma7', 'M7', 'Maj7'], { kind: 'major-seventh' });
def(['△', '△7'], { kind: 'major-seventh', sym: '△' });
def(['maj9', 'ma9', 'M9'], { kind: 'major-ninth' });
def(['△9'], { kind: 'major-ninth', sym: '△' });
def(['maj11', 'M11'], { kind: 'major-11th' });
def(['△11'], { kind: 'major-11th', sym: '△' });
def(['maj13', 'M13'], { kind: 'major-13th' });
def(['△13'], { kind: 'major-13th', sym: '△' });
def(['m7', 'mi7', 'min7'], { kind: 'minor-seventh' });
def(['-7'], { kind: 'minor-seventh', sym: '-' });
def(['m9', 'mi9', 'min9'], { kind: 'minor-ninth' });
def(['-9'], { kind: 'minor-ninth', sym: '-' });
def(['m11', 'min11'], { kind: 'minor-11th' });
def(['-11'], { kind: 'minor-11th', sym: '-' });
def(['m13', 'min13'], { kind: 'minor-13th' });
def(['-13'], { kind: 'minor-13th', sym: '-' });
def(['6'], { kind: 'major-sixth' });
def(['69', '6/9'], { kind: 'major-sixth', degrees: [hide(9, 'add')] });
def(['m6', 'min6'], { kind: 'minor-sixth' });
def(['-6'], { kind: 'minor-sixth', sym: '-' });
def(['m69'], { kind: 'minor-sixth', degrees: [hide(9, 'add')] });
def(['-69'], { kind: 'minor-sixth', sym: '-', degrees: [hide(9, 'add')] });
def(['m7b5', 'mi7b5', 'min7b5', '-7b5'], { kind: 'half-diminished' });
def(['ø', 'ø7'], { kind: 'half-diminished', sym: 'ø' });
def(['dim7'], { kind: 'diminished-seventh' });
def(['°7', 'o7'], { kind: 'diminished-seventh', sym: '°' });
def(['aug7'], { kind: 'augmented-seventh' });
def(['+7'], { kind: 'augmented-seventh', sym: '+' });
def(['mmaj7', 'mM7', 'mMaj7', 'minmaj7', 'm△7', 'm△'], { kind: 'major-minor' });
def(['-△7', '-△'], { kind: 'major-minor', sym: '-△' });
def(['sus', 'sus4'], { kind: 'suspended-fourth' });
def(['sus2'], { kind: 'suspended-second' });
def(['7sus', '7sus4'], { kind: 'dominant', degrees: [hide(4, 'add'), hide(3, 'subtract')] });
def(['5'], { kind: 'power' });
def(['add9', 'add2'], { kind: 'major', degrees: [hide(9, 'add')] });
def(['madd9'], { kind: 'minor', degrees: [hide(9, 'add')] });

/** 長い書き方から先に試す（「m7b5」を「m7」＋「b5」と読まないように） */
const NAMES = Object.keys(Q).sort((a, b) => b.length - a.length);

const ACC: Record<string, number> = { '': 0, b: -1, '#': 1, bb: -2, '##': 2, x: 2 };

/** iPadの日本語キーボードの全角や、似た記号をそろえる */
function normalize(s: string): string {
  return s
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .replace(/[ΔΔ∆^]/g, '△')
    .replace(/[ー−–—]/g, '-')
    .replace(/[Ø⌀]/g, 'ø')
    .replace(/[º˚]/g, '°')
    .replace(/♭/g, 'b')
    .replace(/♯/g, '#')
    .replace(/𝄫/g, 'bb')
    .replace(/𝄪/g, '##');
}

const NOTE = /^([A-Ga-g])(bb|##|b|#|x)?/;

function note(s: string): { step: Step; alter: number; rest: string } | undefined {
  const m = NOTE.exec(s);
  if (!m) return undefined;
  return { step: m[1]!.toUpperCase() as Step, alter: ACC[m[2] ?? '']!, rest: s.slice(m[0].length) };
}

/** 「b9」「#11」「13」「add9」「no3」を構成音に。読めなければ undefined */
function tension(t: string): Degree | undefined {
  const m = /^(add|no|omit)?(bb|##|b|#|\+|-)?(\d{1,2})$/.exec(t);
  if (!m) return undefined;
  const value = Number(m[3]);
  if (![2, 3, 4, 5, 6, 7, 9, 11, 13].includes(value)) return undefined;
  const sign = m[2] ?? '';
  const alter = sign === '+' ? 1 : sign === '-' ? -1 : ACC[sign]!;
  if (m[1] === 'no' || m[1] === 'omit') return sign ? undefined : { value, alter: 0, type: 'subtract' };
  return { value, alter, type: value === 5 && alter !== 0 ? 'alter' : 'add' };
}

/** 種類のあとに続けて書いたテンション（G7b9#11 の「b9#11」）を分ける */
function inlineTensions(s: string): Degree[] | undefined {
  const out: Degree[] = [];
  const re = /(?:add|no|omit)?(?:bb|##|b|#|\+)?\d{1,2}/y;
  let i = 0;
  while (i < s.length) {
    re.lastIndex = i;
    const m = re.exec(s);
    const d = m && tension(m[0]);
    if (!m || !d) return undefined;
    out.push(d);
    i = re.lastIndex;
  }
  return out;
}

/** コードネームの文字を読む。読めないときは、どこが読めないかを返す */
export function parseChord(input: string): ParseResult {
  let s = normalize(input);
  if (!s) return { ok: false, message: 'コードネームが空です' };
  if (/^n\.?c\.?$/i.test(s)) return { ok: true, chord: { root: { step: 'C', alter: 0 }, kind: 'none', kindAttrs: { text: 'N.C.' } } };

  const root = note(s);
  if (!root) return { ok: false, message: `「${input}」：最初は根音（A〜G）にしてください` };
  s = root.rest;

  // 分数コードのベース（最後の「/E」「/B♭」）
  let bass: ChordBody['bass'];
  const slash = /\/([A-Ga-g](?:bb|##|b|#|x)?)$/.exec(s);
  if (slash) {
    const b = note(slash[1]!)!;
    bass = { step: b.step, alter: b.alter };
    s = s.slice(0, slash.index);
  }

  // かっこの中のテンション「(♭9,♯11)」。m(maj7)・m(add9) は種類の書き方の一部として読む
  s = s.replace(/\((maj7|add9)\)/, '$1');
  const degrees: Degree[] = [];
  for (const m of s.matchAll(/\(([^()]*)\)/g)) {
    for (const t of m[1]!.split(/[,/]/).filter(Boolean)) {
      const d = tension(t);
      if (!d) return { ok: false, message: `「${input}」：かっこの中の「${t}」が読めません` };
      degrees.push(d);
    }
  }
  s = s.replace(/\([^()]*\)/g, '');
  if (/[()]/.test(s)) return { ok: false, message: `「${input}」：かっこの組が合っていません` };

  const name = NAMES.find((n) => s.startsWith(n) && inlineTensions(s.slice(n.length)));
  if (name === undefined) return { ok: false, message: `「${input}」：種類の書き方が読めません` };
  const q = Q[name]!;
  const extra = inlineTensions(s.slice(name.length))!;

  const chord: ChordBody = { root: { step: root.step, alter: root.alter }, kind: q.kind };
  // 表示の文字：記号の種類は記号を除いた残り（use-symbols）、文字の種類は打ったとおり
  if (q.sym !== undefined) chord.kindAttrs = { text: name.slice(q.sym.length), 'use-symbols': 'yes' };
  else chord.kindAttrs = { text: name };
  const all = [...(q.degrees ?? []), ...extra, ...degrees];
  if (all.length) chord.degrees = all;
  if (bass) chord.bass = bass;
  return { ok: true, chord };
}
