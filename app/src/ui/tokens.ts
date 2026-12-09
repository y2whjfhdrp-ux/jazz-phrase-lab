// V2：デザインの決まり（デザイントークン）の正本。2026-12-09に守谷さんが選んだ「B 五線紙」（app/docs/Design.md）。
// 画面のCSSは tokens.css の変数（例：var(--color-accent)）を名前で呼ぶ。tokens.css はこのファイルの書き写しで、
// 値が同じかは test/unit/ui/tokens.test.ts が確かめる。楽譜の描画（TypeScript側）の色はここから読む。

export type Theme = 'light' | 'dark';

export interface ColorTokens {
  /** 画面の地 */
  bg: string;
  /** カード・パネル・シートなどの面 */
  surface: string;
  /** ボタンの地（B案は線で囲むボタンなので面と同じ） */
  button: string;
  /** 文字 */
  fg: string;
  /** 弱い文字（補足・ラベル） */
  muted: string;
  /** 線（枠・区切り） */
  line: string;
  /** 強調（主ボタン・選んでいる切り替え）の塗り */
  accent: string;
  /** 強調の塗りの上の文字 */
  onAccent: string;
  /** 強調色の文字（リンク・送信待ちなど） */
  accentText: string;
  /** 削除・失敗 */
  danger: string;
  /** 注意（未保存・競合） */
  warning: string;
  /** 成功（保存済み・同期済み） */
  success: string;
  /** 楽譜の紙 */
  paper: string;
  /** 楽譜のインク（五線・音符・記号・コードネーム。白黒のまま） */
  ink: string;
  /** 選んだ音・区間・入力カーソル */
  select: string;
  /** 再生位置 */
  playhead: string;
}

export const COLORS: Record<Theme, ColorTokens> = {
  light: {
    bg: '#f4f0e8',
    surface: '#fffdf8',
    button: '#fffdf8',
    fg: '#23201b',
    muted: '#675f54',
    line: '#d8cfbf',
    accent: '#2b4c7e',
    onAccent: '#ffffff',
    accentText: '#2b4c7e',
    danger: '#b42318',
    warning: '#8f4a00',
    success: '#2f6b3a',
    paper: '#fffdf8',
    ink: '#23201b',
    select: '#2b4c7e',
    playhead: '#c2410c',
  },
  dark: {
    bg: '#1a1815',
    surface: '#25221e',
    button: '#25221e',
    fg: '#f1ece2',
    muted: '#ada392',
    line: '#433d35',
    accent: '#4a72b3',
    onAccent: '#ffffff',
    accentText: '#a9c1ea',
    danger: '#f2867a',
    warning: '#f0b45a',
    success: '#7cc98a',
    paper: '#211f1b',
    ink: '#f1ece2',
    select: '#8fb0ea',
    playhead: '#f08a4b',
  },
};

/** 文字の大きさ（px）。xs＝注記、sm＝本文・ボタン、md＝入力欄・一覧の名前（iPadで拡大されない16px以上）、lg＝小見出し、xl＝見出し */
export const FONT = { xs: 13, sm: 15, md: 17, lg: 20, xl: 24 } as const;
/** 余白（px、4きざみ） */
export const SPACE = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 24, 6: 32 } as const;
/** 角の丸み（px）。sm＝小さな印、md＝ボタン・入力欄、lg＝カード・楽譜の枠、xl＝下のシート */
export const RADIUS = { sm: 4, md: 6, lg: 10, xl: 16 } as const;
/** 指で押せる最小の大きさ（px、POC-03） */
export const TOUCH = 44;

/** 色の名前 → CSSの変数名（onAccent → --color-on-accent） */
export function cssVarName(key: string): string {
  return '--color-' + key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
}

/** #rrggbb の相対輝度（WCAG 2.2） */
function luminance(hex: string): number {
  const ch = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = ch.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** 2色のコントラスト比（1〜21）。本文は4.5以上、線や形は3以上が基準 */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** #rrggbb に透明度を付けた rgba()（区間の帯など、薄く重ねる色） */
export function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
