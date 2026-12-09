// V5：練習タブと楽譜の色に、デザインの決まり（ui/tokens.ts・tokens.css）以外の色の直書きが残っていないことを数える。
// 色は「#」で始まる16進（#fff・#ff9f0a）と rgb()/rgba() の直書きを数える。決まりの変数 var(--color-…) と、
// tokens.ts の COLORS から読む書き方だけを使う。
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '../../../src');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
/** コメントを除いてから色の直書きを探す（説明の文に色の値を書くのは構わない） */
function hardColors(src: string): string[] {
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  return code.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? [];
}

const practice = readdirSync(join(root, 'screens/practice')).map((f) => `screens/practice/${f}`);
const files = ['render/marks.ts', 'render/score-render.ts', 'screens/ScoreView.tsx', ...practice];

describe('V5の担当ファイルに色の直書きがない', () => {
  it.each(files)('%s', (f) => {
    expect(hardColors(read(f))).toEqual([]);
  });
  it('styles.css の再生位置の線', () => {
    const css = read('styles.css');
    const part = css.slice(css.indexOf('.playhead-line'), css.indexOf('.marks {'));
    expect(part.length).toBeGreaterThan(0);
    expect(hardColors(part)).toEqual([]);
    expect(part).toContain('var(--color-playhead)');
  });
});
