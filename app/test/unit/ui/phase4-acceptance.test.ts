// Phase 4 E6 受入「決まりの一本化」（docs/phase4-acceptance.md、設計文書 docs/phase4-design.md §9）。
// src/ の全部のCSS・ts・tsx を読み、色の直書きが「決まりの正本（ui/tokens.ts・ui/tokens.css）」と
// 理由を書いた例外（app/docs/Design.md §7）のほかに残っていないことを数える。
// あわせて、いままでの6つの色の名前（--bg・--fg・--muted・--line・--accent・--button）が
// どこにも残っていない（定義も使い道も）ことを確かめる（V5で決めた後片付け）。
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '../../../src');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const files = walk(root)
  .filter((p) => /\.(css|ts|tsx)$/.test(p))
  .map((p) => relative(root, p).replace(/\\/g, '/'))
  .sort();

/** 決まりの正本（ここだけは色の値を書く） */
const SOURCES = ['ui/tokens.ts', 'ui/tokens.css'];

/** 理由を書いた例外（Design.md §7 と同じ）。ファイルの中のこの部分だけ数えない */
const EXCEPTIONS: { file: string; why: string; cut: (s: string) => string }[] = [
  {
    file: 'styles.css',
    why: '?perf の速さの表示（開発用。ライトでもダークでも黒地に白で読めるように）',
    cut: (s) => s.replace(/\.perf-meter[^{]*\{[^}]*\}/g, ''),
  },
  {
    file: 'screens/library/import-button.css',
    why: '取り込みの知らせの窓の後ろを暗くする幕（決まりに幕の色はない。ライトもダークも黒の半透明）',
    cut: (s) => s.replace(/rgb\(0 0 0 \/ 0\.\d+\)/g, ''),
  },
];

const read = (p: string) => readFileSync(join(root, p), 'utf8');
/** コメントを除いた中身（説明の文には色の例を書いてよい） */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const hardColors = (s: string) => s.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/g) ?? [];

describe('Phase 4 受入：色の直書きは決まりの正本と例外だけ', () => {
  it('src/ のファイルを読めている', () => {
    expect(files.length).toBeGreaterThan(100);
    for (const s of SOURCES) expect(files).toContain(s);
    for (const e of EXCEPTIONS) expect(files).toContain(e.file);
  });

  it.each(files.filter((f) => !SOURCES.includes(f)))('%s', (f) => {
    const ex = EXCEPTIONS.find((e) => e.file === f);
    const body = code(read(f));
    expect(hardColors(ex ? ex.cut(body) : body)).toEqual([]);
  });

  it('例外は本当に残っている（消えたら表から外す）', () => {
    for (const e of EXCEPTIONS) expect(hardColors(code(read(e.file))).length).toBeGreaterThan(0);
  });
});

describe('Phase 4 受入：いままでの6つの色の名前は残っていない', () => {
  const OLD = /--(bg|fg|muted|line|accent|button)\b(?!-)/g;
  it.each(files)('%s', (f) => {
    expect(code(read(f)).match(OLD) ?? []).toEqual([]);
  });
});
