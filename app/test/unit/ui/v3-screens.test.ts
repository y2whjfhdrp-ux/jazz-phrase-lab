// Phase 4 V3：一覧まわりの画面（一覧・検索・取り込み・ゴミ箱・設定・ログイン・自己テスト・競合の見比べ・新しい版の帯）が
// デザインの決まり（app/docs/Design.md、src/ui/tokens.css）だけで書かれているかを、ファイルを読んで数える。
// 1) CSS：色・文字の大きさ・角の丸みを直接書かない（var(--color-…) などで呼ぶ）。いままでの6つの名前（--bg など）も使わない
// 2) 画面（tsx）：文字の記号（← ＋ ↑ ⚠ ● ○ ✓ ✗ など）をアイコンの代わりに使わない（ui/Icon.tsx のアイコンにする）。
//    文の中の「→」（〜から→〜）は矢印の文字として読むので数えない。行末に「// 文字のまま」と書いた行（コピーして貼る文字の報告など）も数えない
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(fileURLToPath(new URL(`../../../src/${path}`, import.meta.url)), 'utf8');

const CSS = [
  'screens/library/import-button.css',
  'screens/library/search-box.css',
  'screens/settings/settings.css',
  'screens/conflict/conflict.css',
  'screens/update-banner.css',
  'screens/library/phrase-list.css',
];
const TSX = [
  'screens/Library.tsx',
  'screens/library/ImportButton.tsx',
  'screens/library/PhraseList.tsx',
  'screens/library/SearchBox.tsx',
  'screens/settings/Backup.tsx',
  'screens/settings/LibraryLinks.tsx',
  'screens/settings/Login.tsx',
  'screens/settings/PracticeDefaults.tsx',
  'screens/settings/SelfTest.tsx',
  'screens/settings/Settings.tsx',
  'screens/settings/Trash.tsx',
  'screens/conflict/Conflict.tsx',
  'screens/UpdateBanner.tsx',
];

/** コメントを除いた中身（説明の文には記号や色の例を書いてよい） */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

/** 決まりの例外：取り込みの知らせの窓の後ろを暗くする幕（決まりに「幕」の色はなく、ライトもダークも黒の半透明でよい） */
const ALLOWED = [/rgb\(0 0 0 \/ 0\.\d+\)/g];

describe.each(CSS)('%s', (path) => {
  const css = ALLOWED.reduce((s, re) => s.replace(re, ''), code(read(path)));
  it('色を直接書かない（#rrggbb・rgb()・white など）', () => {
    expect(css.match(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|(?<![-\w])(white|black)(?![-\w])/gi) ?? []).toEqual([]);
  });
  it('いままでの6つの色の名前（--bg・--fg・--muted・--line・--accent・--button）を使わない', () => {
    expect(css.match(/var\(--(bg|fg|muted|line|accent|button)\)/g) ?? []).toEqual([]);
  });
  it('文字の大きさ・角の丸みは決まりの名前で呼ぶ（999px の丸い札は例外）', () => {
    const lines = css.split('\n').filter((l) => /^\s*(font-size|border-radius)\s*:/.test(l));
    const bad = lines.filter((l) => !/var\(--(font|radius)-[a-z]+\)|999px|inherit/.test(l));
    expect(bad).toEqual([]);
  });
});

describe.each(TSX)('%s', (path) => {
  it('文字の記号をアイコンの代わりに使わない', () => {
    const text = read(path)
      .split('\n')
      .filter((l) => !/\/\/ 文字のまま/.test(l))
      .join('\n');
    expect(code(text).match(/[←↑↓⚠●○✓✗＋▶■▲▼]/g) ?? []).toEqual([]);
  });
});
