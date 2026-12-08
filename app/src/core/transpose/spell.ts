// 移調の芯の計算（音名と音程）。POC-05の transpose.js から移したもの。規則は変えていない。
// 楽譜の形を知らない小さな計算だけを置く。楽譜全体の移調（index.ts）とMusicXML読込の実音変換（io/musicxml/concert.ts）が共通に使う。
// ここの音程 Iv は幅の制限なし（移調楽器の「長13度下」なども表せる）。画面やコマンドで使う Interval（types.ts）は1オクターブ未満。

/** 音程：音名の文字の数（steps）と半音の数（semis） */
export interface Iv { steps: number; semis: number }
/** 綴った音（octave があれば高さ付き、なければ音名だけ） */
export interface Spelled { step: string; alter: number; octave?: number }

export const LETTERS = 'CDEFGAB';
const NAT = [0, 2, 4, 5, 7, 9, 11];
const LINE = 'FCGDAEB'; // 五度の並び（F＝-1）
/** 減2度：同じ高さで隣の音名（五度の並びで -12） */
export const D2: Iv = { steps: 1, semis: 0 };
export const ZERO: Iv = { steps: 0, semis: 0 };
export const ACC_NAME: Record<string, string> = { '-2': 'flat-flat', '-1': 'flat', '0': 'natural', '1': 'sharp', '2': 'double-sharp' };
/** 12キーの既定の綴り（半音の位置ごと）：長調はD♭・G♭・B、短調はC♯・F♯・G♯ */
const DEFAULT_KEYS = {
  major: ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'],
  minor: ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'],
} as const;

/** 音名が読めないときの失敗（呼ぶ側で自分の失敗の形に直す） */
export class SpellError extends Error {}

export const mod = (a: number, n: number) => ((a % n) + n) % n;
export const li = (step: string) => {
  const i = LETTERS.indexOf(step);
  if (i < 0) throw new SpellError(`音名が読めません（${step}）`);
  return i;
};
export const midi = (p: { step: string; alter: number; octave: number }) => 12 * (p.octave + 1) + NAT[li(p.step)]! + p.alter;
/** 半音の位置（0〜11） */
export const pc = (n: Spelled) => mod(NAT[li(n.step)]! + n.alter, 12);
export const add = (a: Iv, b: Iv): Iv => ({ steps: a.steps + b.steps, semis: a.semis + b.semis });
export const neg = (a: Iv): Iv => ({ steps: -a.steps, semis: -a.semis });
export const octaves = (n: number): Iv => ({ steps: 7 * n, semis: 12 * n });

/** "Bb4"・"F#" のような名前（テストと知らせ用） */
export function name(n: Spelled, withOctave = true): string {
  const a = n.alter > 0 ? '#'.repeat(n.alter) : 'b'.repeat(-n.alter);
  return n.step + a + (withOctave && n.octave !== undefined ? n.octave : '');
}

/** 綴った音（オクターブ付き・なし）に音程を足す */
export function addTo<T extends Spelled>(n: T, iv: Iv): T {
  const hasOct = n.octave !== undefined;
  const oct = hasOct ? n.octave! : 4;
  const abs = li(n.step) + 7 * oct + iv.steps;
  const nl = mod(abs, 7), no = Math.floor(abs / 7);
  const target = 12 * (oct + 1) + NAT[li(n.step)]! + n.alter + iv.semis;
  const out: Spelled = { step: LETTERS[nl]!, alter: target - (12 * (no + 1) + NAT[nl]!) };
  if (hasOct) out.octave = no;
  return out as T;
}

/** 音名 a から b への音程のうち、半音の数が lo〜hi（幅12）に入るもの */
export function between(a: Spelled, b: Spelled, lo: number, hi: number): Iv {
  const d = mod(li(b.step) - li(a.step), 7);
  const a4 = { step: a.step, alter: a.alter, octave: 4 };
  for (let k = -3; k <= 3; k++) {
    const steps = d + 7 * k;
    const r = addTo(a4, { steps, semis: 0 });
    const semis = midi({ step: b.step, alter: b.alter, octave: r.octave! }) - midi(a4);
    if (semis >= lo && semis <= hi) return { steps, semis };
  }
  throw new SpellError(`${name(a)}から${name(b)}への音程を決められません`);
}

// ---------- 調 ----------
/** 五度の並びでの位置（C＝0、G＝1、F＝-1、F♯＝6、B♭＝-2） */
export const fifthsOf = (n: Spelled) => LINE.indexOf(n.step) - 1 + 7 * n.alter;
/** 音程が五度の並びでいくつ動かすか */
export const ivFifths = (iv: Iv) => fifthsOf(addTo({ step: 'C', alter: 0 }, iv));
const isMinor = (mode: string | null | undefined) => mode === 'minor';
/** 調の調号（♯の数、♭は負） */
export const keyFifths = (k: Spelled, mode: string | null | undefined) => fifthsOf(k) - (isMinor(mode) ? 3 : 0);
/** 調号から主音（長調・短調） */
export function tonicOf(fifths: number, mode: string | null | undefined): Spelled {
  const i = fifths + (isMinor(mode) ? 3 : 0) + 1;
  return { step: LINE[mod(i, 7)]!, alter: Math.floor(i / 7) };
}
/** 調号での音名ごとの変化（♯＝1、♭＝-1） */
export function keyAlters(fifths: number): Record<string, number> {
  const alt: Record<string, number> = { C: 0, D: 0, E: 0, F: 0, G: 0, A: 0, B: 0 };
  for (let i = 0; i < Math.abs(fifths); i++) {
    if (fifths > 0) alt['FCGDAEB'[i % 7]!]! += 1;
    else alt['BEADGCF'[i % 7]!]! -= 1;
  }
  return alt;
}
/** 半音の位置からの既定の綴りの主音 */
export function defaultTonic(pitchClass: number, mode: string | null | undefined): Spelled {
  const s = DEFAULT_KEYS[isMinor(mode) ? 'minor' : 'major'][mod(pitchClass, 12)]!;
  return { step: s[0]!, alter: s[1] === '#' ? 1 : s[1] === 'b' ? -1 : 0 };
}
/**
 * 調号に音程を足し、7個以内に直す。fix は直すために足した音程（0か±減2度）で、その区間の音符も同じだけ動かす。
 * raw は直す前の調号（知らせ用）
 */
export function moveKey(fifths: number, iv: Iv): { fifths: number; raw: number; fix: Iv } {
  const raw = fifths + ivFifths(iv);
  if (raw > 7) return { fifths: raw - 12, raw, fix: D2 };
  if (raw < -7) return { fifths: raw + 12, raw, fix: neg(D2) };
  return { fifths: raw, raw, fix: ZERO };
}

// ---------- 綴り ----------
/** 同じ高さの綴り（臨時記号2つまで） */
export function enharmonics<T extends Spelled>(n: T): T[] {
  const out: T[] = [];
  for (let d = -2; d <= 2; d++) {
    const r = addTo(n, { steps: d, semis: 0 });
    if (Math.abs(r.alter) <= 2) out.push(r);
  }
  return out;
}
/** いちばん素直な綴り（同点なら♯・♭の向きを保つ） */
export function plainest<T extends Spelled>(n: T): T {
  const same = (a: T) => (Math.sign(a.alter) === Math.sign(n.alter) ? 1 : 0);
  return enharmonics(n).sort((a, b) => Math.abs(a.alter) - Math.abs(b.alter) || same(b) - same(a))[0]!;
}
/** 移調で臨時記号が新しく2つ以上になったら、いちばん素直な綴りに直す（もとからあるものは残す） */
export function simplifyIfNew<T extends Spelled>(src: T, res: T): T {
  if (Math.abs(res.alter) < 2 || Math.abs(res.alter) <= Math.abs(src.alter)) return res;
  return plainest(res);
}

// ---------- 音程の呼び名 ----------
const IV_NAMES: Record<string, string> = { '0,0': '同度', '1,2': '長2度', '1,1': '短2度', '2,4': '長3度', '2,3': '短3度', '3,5': '完全4度', '3,6': '増4度', '4,6': '減5度', '4,7': '完全5度', '5,9': '長6度', '5,8': '短6度', '6,11': '長7度', '6,10': '短7度', '7,12': '1オクターブ', '8,14': '長9度', '12,21': '長13度' };
/** 「長2度下」「完全4度上」など */
export function intervalLabel(iv: Iv): string {
  const k = `${Math.abs(iv.steps)},${Math.abs(iv.semis)}`;
  return (IV_NAMES[k] || `${Math.abs(iv.steps) + 1}度`) + (iv.semis < 0 ? '下' : iv.semis > 0 ? '上' : '');
}
