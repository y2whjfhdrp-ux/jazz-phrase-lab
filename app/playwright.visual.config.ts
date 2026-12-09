import { defineConfig, devices } from '@playwright/test';

// Phase 4 W0：全画面の写真を撮る道具（npm run shots）。ふだんの画面の自動確認（playwright.config.ts、test/e2e/）とは別で、
// CIでは回さない（設計文書 phase4-design.md §6、判断点4）。写真は shots/<画面の大きさ>-<ライト|ダーク>/ に保存する（リポジトリには入れない）。
// 画面の大きさは e2e と同じ（PC 1440×900、守谷さんのiPad Air 13インチの横 1366×1024・縦 1024×1366）。
// テーマは設定の「端末に合わせる」（最初の値）のまま、ブラウザーのライト／ダークの設定（colorScheme）で切り替える。
const sizes = [
  { name: 'pc', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
  { name: 'ipad-landscape', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 1024 }, hasTouch: true, isMobile: false } },
  { name: 'ipad-portrait', use: { ...devices['Desktop Chrome'], viewport: { width: 1024, height: 1366 }, hasTouch: true, isMobile: false } },
];
const schemes = ['light', 'dark'] as const;

export default defineConfig({
  testDir: 'test/visual',
  outputDir: 'test-results/visual',
  reporter: [['list']],
  // 写真は見ても比べもしない（崩れの判断は人とClaudeが写真を見て行う）ので、失敗した画面があっても残りは最後まで撮る
  use: { baseURL: 'http://localhost:4173', trace: 'off', storageState: 'test/e2e/signed-in.json' },
  webServer: {
    command: 'npm run preview',
    url: 'http://localhost:4173',
    reuseExistingServer: true,
  },
  projects: sizes.flatMap((s) =>
    schemes.map((scheme) => ({ name: `${s.name}-${scheme}`, use: { ...s.use, colorScheme: scheme } })),
  ),
});
