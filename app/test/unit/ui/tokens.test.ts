// V2：デザインの決まり（デザイントークン）の試験。
// 1) 文字と背景の見分けやすさ（コントラスト比）が基準を満たすか（WCAG 2.2 1.4.3：本文4.5:1、1.4.11：形や線3:1）
// 2) tokens.css に書いた値が tokens.ts と同じか（値の置き場所は tokens.ts が正本。CSSは書き写し）
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { COLORS, FONT, RADIUS, SPACE, TOUCH, contrast, cssVarName } from '../../../src/ui/tokens';

const css = readFileSync(fileURLToPath(new URL('../../../src/ui/tokens.css', import.meta.url)), 'utf8');

/** CSSの中の、ある見出し（セレクター）の { } の中身 */
function block(selector: string): string {
  const i = css.indexOf(selector + ' {');
  expect(i, `${selector} が tokens.css にない`).toBeGreaterThanOrEqual(0);
  const start = css.indexOf('{', i) + 1;
  return css.slice(start, css.indexOf('}', start));
}
function vars(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of text.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) out[m[1]!] = m[2]!.trim();
  return out;
}

describe('コントラスト比の計算', () => {
  it('白と黒は21:1、同じ色は1:1', () => {
    expect(contrast('#ffffff', '#000000')).toBeCloseTo(21, 5);
    expect(contrast('#2b4c7e', '#2b4c7e')).toBeCloseTo(1, 5);
  });
  it('順番を入れ替えても同じ', () => {
    expect(contrast('#675f54', '#f4f0e8')).toBeCloseTo(contrast('#f4f0e8', '#675f54'), 10);
  });
});

describe.each(['light', 'dark'] as const)('%s の色', (theme) => {
  const c = COLORS[theme];
  const text: [string, string, string][] = [
    ['文字', c.fg, c.bg],
    ['文字（面の上）', c.fg, c.surface],
    ['文字（ボタンの上）', c.fg, c.button],
    ['弱い文字', c.muted, c.bg],
    ['弱い文字（面の上）', c.muted, c.surface],
    ['強調の上の文字', c.onAccent, c.accent],
    ['強調色の文字', c.accentText, c.bg],
    ['強調色の文字（面の上）', c.accentText, c.surface],
    ['削除の文字', c.danger, c.bg],
    ['削除の文字（面の上）', c.danger, c.surface],
    ['注意の文字', c.warning, c.bg],
    ['注意の文字（面の上）', c.warning, c.surface],
    ['成功の文字', c.success, c.bg],
    ['楽譜（紙の上のインク）', c.ink, c.paper],
  ];
  it.each(text)('%s は4.5:1以上', (_name, fg, bg) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });
  const shapes: [string, string, string][] = [
    ['選択の枠', c.select, c.paper],
    ['再生位置の線', c.playhead, c.paper],
    ['強調の塗り（背景との境）', c.accent, c.bg],
  ];
  it.each(shapes)('%s は3:1以上', (_name, fg, bg) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(3);
  });
});

describe('tokens.css は tokens.ts の書き写し', () => {
  it('ライトの色（:root）', () => {
    const v = vars(block(':root'));
    for (const [k, val] of Object.entries(COLORS.light)) expect(v[cssVarName(k)], k).toBe(val);
  });
  it('ダークの色（設定で「ダーク」）', () => {
    const v = vars(block(":root[data-theme='dark']"));
    for (const [k, val] of Object.entries(COLORS.dark)) expect(v[cssVarName(k)], k).toBe(val);
  });
  it('ダークの色（端末がダークで、設定が「ライト」でないとき）', () => {
    const v = vars(block(":root:not([data-theme='light'])"));
    for (const [k, val] of Object.entries(COLORS.dark)) expect(v[cssVarName(k)], k).toBe(val);
  });
  it('文字の大きさ・余白・角の丸み・押せる大きさ', () => {
    const v = vars(block(':root'));
    for (const [k, px] of Object.entries(FONT)) expect(v[`--font-${k}`], k).toBe(`${px}px`);
    for (const [k, px] of Object.entries(SPACE)) expect(v[`--space-${k}`], k).toBe(`${px}px`);
    for (const [k, px] of Object.entries(RADIUS)) expect(v[`--radius-${k}`], k).toBe(`${px}px`);
    expect(v['--touch']).toBe(`${TOUCH}px`);
  });
  it('押せる大きさは44px以上（iPad）', () => {
    expect(TOUCH).toBeGreaterThanOrEqual(44);
  });
  it('入力欄の文字は16px以上（iPadのSafariは16px未満の入力欄を押すと画面を拡大してしまう）', () => {
    expect(FONT.md).toBeGreaterThanOrEqual(16);
  });
});
